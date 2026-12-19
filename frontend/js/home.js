/* UzGrape — bosh sahifa: katalog, kalkulyator (jonli narx va muddat), kuzatish */
(function () {
  'use strict';
  const { html, raw, mount, $, $$, api, fmt, icon, grapeArt, mix, debounce, meta, store, session, statusBadge } = UG;

  UG.renderHeader();
  mount($('#ic-search'), icon('search', 18));
  mount($('#foot-mark'), UG.brandMark());
  $('#foot-mark svg').style.cssText = 'width:26px;height:26px';

  const state = { M: null, varieties: [], q: { variety_id: null, pack_type: 'box10', boxes: 100, country_code: 'RU', mode: 'truck' } };

  /* ------------------------------------------------------------ boshlash */
  async function init() {
    try {
      state.M = await meta();
    } catch (e) {
      mount($('#quote-form'), html`<div class="empty"><strong>Ma'lumotlarni yuklab bo'lmadi</strong>${e.message}</div>`);
      return;
    }
    renderPromises();
    renderDestinations();
    renderFooter();
    renderTrackDemo();
    api('/stats').then(renderFacts).catch(() => {});
    await loadCatalog(true);
    buildQuoteForm();
    drawCrate();
    runQuote();
  }

  function renderFacts(s) {
    mount($('#hero-facts'), html`
      <div><dd>${s.varieties}</dd><dt>uzum navi</dt></div>
      <div><dd>${s.destinations}</dd><dt>yo'nalish</dt></div>
      <div><dd>${fmt.int(s.stock_kg / 1000)} t</dd><dt>omborda tayyor</dt></div>`);
  }

  function renderFooter() {
    const c = state.M.company;
    mount($('#foot-company'), html`${c.name}<br>${c.email} · ${c.phone}`);
  }

  function renderPromises() {
    const items = [
      ['snow', "0…+2 °C sovuq zanjir", "Terim joyidan qabul qilguncha sovutgichli omborxona va refrijerator transport."],
      ['file', "Hujjatlar tayyor", "Commercial Invoice, Packing List, fitosanitar sertifikat va kelib chiqish guvohnomasi."],
      ['clock', "Aniq muddat oralig'i", "Kalkulyator yo'l uzunligi, chegaralar va bojxonani hisobga olib sana oralig'ini beradi."],
    ];
    mount($('#promises'), html`${items.map(([ic, t, d]) => html`
      <div class="promise"><span class="pi">${icon(ic, 22)}</span><div><h3>${t}</h3><p>${d}</p></div></div>`)}`);
  }

  function renderDestinations() {
    mount($('#th-truck'), icon('truck', 15));
    mount($('#th-air'), icon('plane', 15));
    const cell = (d) => (d ? html`<td class="days">${d}+ kun</td>` : html`<td class="days na">—</td>`);
    mount($('#dest-body'), html`${state.M.countries.map((c) => html`
      <tr><td><b>${c.name}</b></td><td>${c.hub}</td>${cell(c.truck_days)}${cell(c.air_days)}</tr>`)}`);
  }

  /* ------------------------------------------------------------ katalog */
  let regionsFilled = false;
  async function loadCatalog(first) {
    const params = new URLSearchParams({
      q: $('#f-q').value.trim(), region: $('#f-region').value, sort: $('#f-sort').value,
      in_stock: $('#f-stock').checked ? '1' : '0',
    });
    if (first) mount($('#catalog'), html`${[1, 2, 3].map(() => html`<div class="skeleton" style="height:470px;border-radius:28px"></div>`)}`);
    let data;
    try { data = await api(`/varieties?${params}`); }
    catch (e) { mount($('#catalog'), html`<div class="empty" style="grid-column:1/-1"><strong>Katalogni yuklab bo'lmadi</strong>${e.message}</div>`); return; }

    if (!regionsFilled) {
      regionsFilled = true;
      $('#f-region').insertAdjacentHTML('beforeend', data.regions.map((r) => `<option value="${UG.esc(r)}">${UG.esc(r)}</option>`).join(''));
    }
    state.varieties = data.items;
    if (first) state.allVarieties = data.items;
    renderCatalog();
  }

  function renderCatalog() {
    const items = state.varieties;
    if (!items.length) {
      mount($('#catalog'), html`<div class="empty" style="grid-column:1/-1"><strong>Hech narsa topilmadi</strong>Qidiruv yoki filtrni o'zgartirib ko'ring.</div>`);
      return;
    }
    const maxStock = Math.max(...items.map((v) => v.stock_kg), 1);
    const stockLabel = { ok: 'Mavjud', low: 'Kam qoldi', out: 'Tugagan' };
    mount($('#catalog'), html`${items.map((v) => html`
      <article class="vcard">
        <div class="vart" style="--tint:${mix(v.color_hex, '#ffffff', 0.82)}">
          <span class="badge ${v.stock_status}">${icon(v.stock_status === 'ok' ? 'checkc' : 'alert', 14)}${stockLabel[v.stock_status]}</span>
          ${v.seedless ? html`<span class="seedless">Urug'siz</span>` : ''}
          ${grapeArt(v)}
        </div>
        <div class="vbody">
          <div>
            <h3>${v.name}</h3>
            <div class="where">${icon('pin', 15)}${v.region} · ${v.season}</div>
          </div>
          <p class="desc">${v.description}</p>
          <div class="vmeta">
            <span>Shakar<b>${fmt.num(v.brix)}° Brix</b></span>
            <span>Ta'mi<b>${v.taste || '—'}</b></span>
          </div>
          <div class="stockbar ${v.stock_status}" aria-hidden="true"><i style="width:${Math.max(3, (v.stock_kg / maxStock) * 100)}%"></i></div>
          <div class="stocktext"><span>Omborda</span><span>${fmt.kg(v.stock_kg)}</span></div>
          <div class="vfoot">
            <div class="vprice">${fmt.usd2(v.price_usd)}<small> / kg</small></div>
            <button class="btn btn-grape btn-sm" data-pick="${v.id}" ${v.stock_status === 'out' ? 'disabled' : ''}>Hisoblash</button>
          </div>
        </div>
      </article>`)}`);
  }

  $('#catalog').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-pick]');
    if (!btn) return;
    state.q.variety_id = Number(btn.dataset.pick);
    const sel = $('#q-variety');
    if (sel) sel.value = String(state.q.variety_id);
    $('#kalkulyator').scrollIntoView({ behavior: 'smooth', block: 'center' });
    const card = $('#quote-form');
    card.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.015)' }, { transform: 'scale(1)' }], { duration: 450 });
    runQuote();
  });
  const reload = debounce(() => loadCatalog(false), 220);
  ['#f-q'].forEach((s) => $(s).addEventListener('input', reload));
  ['#f-region', '#f-sort', '#f-stock'].forEach((s) => $(s).addEventListener('change', () => loadCatalog(false)));

  /* ------------------------------------------------------------ yashikdagi uzumlar */
  function drawCrate() {
    const all = state.allVarieties || [];
    const prefer = ['Qora kishmish', 'Husayni', 'Toyfi', 'Nimrang'];
    const pick = prefer.map((n) => all.find((v) => v.name === n)).filter(Boolean);
    const list = pick.length >= 3 ? pick : all.slice(0, 4);
    mount($('#crate-grapes'), html`${list.map((v) => grapeArt(v))}`);
  }

  /* ------------------------------------------------------------ kalkulyator */
  function buildQuoteForm() {
    const { M } = state;
    const all = state.allVarieties || [];
    const available = all.filter((v) => v.stock_status !== 'out');
    state.q.variety_id = (available.find((v) => v.name === 'Husayni') || available[0] || all[0] || {}).id;
    mount($('#quote-form'), html`
      <div class="quote-title"><h2>Narx va yetkazish muddati</h2><span class="hint">Jonli hisob</span></div>
      <div class="quote-fields">
        <div class="field full"><label for="q-variety">Uzum navi</label>
          <select class="select" id="q-variety">${all.map((v) => html`<option value="${v.id}" ${v.id === state.q.variety_id ? 'selected' : ''} ${v.stock_status === 'out' ? 'disabled' : ''}>${v.name} — ${fmt.usd2(v.price_usd)}/kg${v.stock_status === 'out' ? ' (tugagan)' : ''}</option>`)}</select></div>
        <div class="field"><span class="label" id="lbl-pack">Qadoqlash</span>
          <div class="seg" role="radiogroup" aria-labelledby="lbl-pack">${M.packs.map((p) => html`
            <label><input type="radio" name="pack" value="${p.id}" ${p.id === state.q.pack_type ? 'checked' : ''}><span>${p.kg} kg · ${p.id === 'box5' ? 'yashik' : 'quti'}</span></label>`)}</div>
          <span class="hint" id="pack-hint"></span></div>
        <div class="field"><label for="q-boxes">Qutilar soni</label>
          <div class="stepper"><button type="button" data-step="-10" aria-label="Kamaytirish">−</button>
            <input id="q-boxes" type="number" inputmode="numeric" min="1" max="5000" value="${state.q.boxes}">
            <button type="button" data-step="10" aria-label="Ko'paytirish">+</button></div>
          <span class="hint" id="boxes-hint"></span></div>
        <div class="field"><label for="q-country">Qayerga yetkazamiz</label>
          <select class="select" id="q-country">${M.countries.map((c) => html`<option value="${c.code}" ${c.code === state.q.country_code ? 'selected' : ''}>${c.name} (${c.hub})</option>`)}</select></div>
        <div class="field"><span class="label" id="lbl-mode">Transport</span>
          <div class="seg" role="radiogroup" aria-labelledby="lbl-mode" id="mode-seg">${M.modes.map((m) => html`
            <label><input type="radio" name="mode" value="${m.id}" ${m.id === state.q.mode ? 'checked' : ''}><span>${icon(m.id === 'air' ? 'plane' : 'truck', 16)}${m.short}</span></label>`)}</div></div>
      </div>
      <div class="quote-result" id="quote-result" aria-live="polite"></div>
      <button type="button" class="btn btn-accent btn-block" id="q-order">Shu buyurtmani rasmiylashtirish</button>`);

    const form = $('#quote-form');
    form.addEventListener('submit', (e) => e.preventDefault());
    form.addEventListener('change', (e) => {
      const t = e.target;
      if (t.id === 'q-variety') state.q.variety_id = Number(t.value);
      if (t.name === 'pack') state.q.pack_type = t.value;
      if (t.name === 'mode') state.q.mode = t.value;
      if (t.id === 'q-country') state.q.country_code = t.value;
      syncModes();
      runQuote();
    });
    $('#q-boxes').addEventListener('input', (e) => {
      const n = Math.max(1, Math.min(5000, parseInt(e.target.value, 10) || 0));
      state.q.boxes = n || 1;
      if (e.target.value !== '' && Number(e.target.value) !== n) e.target.value = n;
      updateHints();
      runQuoteSoon();
    });
    form.addEventListener('click', (e) => {
      const step = e.target.closest('[data-step]');
      if (step) {
        const input = $('#q-boxes');
        input.value = Math.max(1, Math.min(5000, (parseInt(input.value, 10) || 1) + Number(step.dataset.step)));
        state.q.boxes = Number(input.value);
        updateHints(); runQuote();
      }
      if (e.target.closest('#q-order')) goOrder();
    });
    syncModes();
    updateHints();
  }

  function syncModes() {
    const c = state.M.countries.find((x) => x.code === state.q.country_code);
    $$('input[name="mode"]').forEach((r) => { r.disabled = (r.value === 'truck' && !c.truck_ok) || (r.value === 'air' && !c.air_ok); });
    if ((state.q.mode === 'truck' && !c.truck_ok) || (state.q.mode === 'air' && !c.air_ok)) {
      state.q.mode = c.truck_ok ? 'truck' : 'air';
    }
    $$('input[name="mode"]').forEach((r) => { r.checked = r.value === state.q.mode; });
  }

  function updateHints() {
    const pack = state.M.packs.find((p) => p.id === state.q.pack_type);
    $('#pack-hint').textContent = pack.material;
    $('#boxes-hint').textContent = `= ${fmt.int(state.q.boxes * pack.kg)} kg sof og'irlik`;
  }

  let seq = 0;
  const runQuoteSoon = debounce(() => runQuote(), 250);
  async function runQuote() {
    const box = $('#quote-result');
    if (!box || !state.q.variety_id) return;
    const mine = ++seq;
    const payload = { items: [{ variety_id: state.q.variety_id, pack_type: state.q.pack_type, boxes: state.q.boxes }], country_code: state.q.country_code, mode: state.q.mode };
    try {
      const q = await api('/quote', { method: 'POST', body: payload });
      if (mine !== seq) return;
      renderQuote(q);
    } catch (e) {
      if (mine !== seq) return;
      mount(box, html`<div class="form-error">${e.message}</div>`);
    }
  }

  function renderQuote(q) {
    const p = q.price, e = q.eta, t = q.totals;
    const phases = [['Qadoqlash', e.prep_days], ['Bojxona', e.export_customs_days], ["Yo'lda", e.transit_days], ['Topshirish', e.clearance_days]];
    mount($('#quote-result'), html`
      <div class="q-total">
        <div><small class="muted">Jami, yetkazib berish bilan (DAP)</small><div class="amount">${fmt.usd(p.total, 0)}</div></div>
        <div class="per">1 kg ≈ <b>${fmt.usd2(p.per_kg_delivered)}</b><br>${fmt.int(t.net_kg)} kg · ${fmt.int(t.boxes)} quti</div>
      </div>
      <div class="q-eta">
        ${icon('calendar', 28)}
        <div><strong>${fmt.range(e.date_from, e.date_to)}</strong>
          <small>${e.days_min}–${e.days_max} kun ichida · Toshkent → ${q.country.hub}${t.trucks ? ` · ${t.trucks} ta fura` : ''}</small></div>
      </div>
      <div class="phases" aria-hidden="true">${phases.map(([, d]) => html`<span style="flex:${d}"></span>`)}</div>
      <div class="phase-legend">${phases.map(([n, d]) => html`<span>${n} · ${d} k</span>`)}</div>
      <div class="q-break">
        <div><span>Uzum (${fmt.int(t.net_kg)} kg)</span><span class="num">${fmt.usd(p.subtotal, 2)}</span></div>
        ${p.discount ? html`<div class="disc"><span>Hajm chegirmasi ${fmt.num(p.discount_pct)}%</span><span class="num">−${fmt.usd(p.discount, 2)}</span></div>` : ''}
        <div><span>Qadoq</span><span class="num">${fmt.usd(p.packaging, 2)}</span></div>
        <div><span>Yuk haqi (${q.mode === 'air' ? 'avia' : 'avto'}, ${fmt.int(q.distance_km)} km)</span><span class="num">${fmt.usd(p.freight, 2)}</span></div>
        <div><span>Sug'urta</span><span class="num">${fmt.usd(p.insurance, 2)}</span></div>
        <div><span>Eksport hujjatlari</span><span class="num">${fmt.usd(p.docs_fee, 2)}</span></div>
        <div class="sum"><span>Jami</span><span class="num">${fmt.usd(p.total, 2)}</span></div>
      </div>
      ${q.warnings.map((w) => html`<div class="q-note">${w}</div>`)}
      ${q.next_discount ? html`<div class="q-tip">Yana ${fmt.int(q.next_discount.missing_kg)} kg qo'shsangiz, chegirma ${fmt.num(q.next_discount.percent)}% bo'ladi.</div>` : ''}`);
  }

  function goOrder() {
    store.set('ug_draft', {
      items: [{ variety_id: state.q.variety_id, pack_type: state.q.pack_type, boxes: state.q.boxes }],
      country_code: state.q.country_code, mode: state.q.mode,
    });
    location.href = session('customer').get() ? '/account.html#new' : '/login.html?next=' + encodeURIComponent('/account.html#new');
  }

  /* ------------------------------------------------------------ kuzatish */
  function renderTrackDemo() {
    const code = state.M.demo_track_code;
    if (!code) return;
    const p = $('#track-demo');
    p.hidden = false;
    mount(p, html`Demo uchun yo'ldagi buyurtma kodi: <button type="button" id="demo-code">${code}</button>`);
    $('#demo-code').addEventListener('click', () => { $('#track-code').value = code; doTrack(code); });
  }

  async function doTrack(code) {
    const out = $('#track-result');
    code = (code || '').trim().toUpperCase();
    if (!code) { mount(out, html`<div class="form-error">Buyurtma kodini kiriting (masalan UZG-7K3M9Q).</div>`); return; }
    mount(out, html`<div class="skeleton" style="height:180px"></div>`);
    try {
      const t = await api(`/track/${encodeURIComponent(code)}`);
      mount(out, html`
        <div class="track-meta"><span>Kod: <b>${t.code}</b></span><span>Yo'nalish: <b>${t.city}, ${t.country_name}</b></span>
          <span>Yuk: <b>${fmt.int(t.total_kg)} kg · ${fmt.int(t.total_boxes)} quti</b></span><span>Transport: <b>${t.mode === 'air' ? 'Aviayuk' : 'Sovutgichli fura'}</b></span></div>
        ${window.Tracker.render(t.tracking)}`);
    } catch (e) {
      mount(out, html`<div class="form-error">${e.message}</div>`);
    }
  }
  $('#track-form').addEventListener('submit', (e) => { e.preventDefault(); doTrack($('#track-code').value); });

  init();
})();
