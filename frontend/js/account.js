/* UzGrape — mijoz paneli: dashboard, buyurtmalar, yangi buyurtma, tracking */
(function () {
  'use strict';
  const { html, raw, mount, $, $$, api, fmt, icon, statusBadge, payBadge, toast, confirmDialog, withBusy, debounce, meta, store, session } = UG;

  const sess = session('customer').get();
  if (!sess?.token) { location.replace('/login.html?next=' + encodeURIComponent(location.pathname + location.hash)); return; }
  const user = sess.user;

  mount($('#m-mark'), UG.brandMark()); mount($('#s-mark'), UG.brandMark());
  $('#m-mark svg').style.cssText = 'width:26px;height:26px'; $('#s-mark svg').style.cssText = 'width:30px;height:30px';
  mount($('#menu-btn'), icon('menu', 20));

  const view = $('#view');
  const A = (path, opts = {}) => api(path, { role: 'customer', ...opts });
  const S = { M: null, varieties: [], summary: null, timer: null };

  /* ------------------------------------------------------------ yon panel */
  function renderSidebar(current) {
    const items = [
      ['#dashboard', 'home', 'Boshqaruv'],
      ['#orders', 'list', 'Buyurtmalarim', S.summary?.active || 0],
      ['#new', 'plus', 'Yangi buyurtma'],
    ];
    mount($('#side-nav'), html`${items.map(([href, ic, label, count]) => html`
      <a href="${href}" ${current === href ? raw('aria-current="page"') : ''}>${icon(ic, 19)}<span>${label}</span>${count ? html`<span class="count">${count}</span>` : ''}</a>`)}
      <a href="/#katalog">${icon('grape', 19)}<span>Uzum katalogi</span></a>
      <a href="/#kuzatish">${icon('search', 19)}<span>Kod bo'yicha kuzatish</span></a>`);
    mount($('#side-foot'), html`<strong>${user.name}</strong><span>${user.company || user.email}</span>
      <button class="btn btn-ghost btn-sm" id="logout">${icon('logout', 16)}Chiqish</button>`);
    $('#logout').addEventListener('click', () => { session('customer').clear(); location.href = '/'; });
  }
  $('#menu-btn').addEventListener('click', () => {
    const open = $('#sidebar').classList.toggle('open');
    $('#menu-btn').setAttribute('aria-expanded', open);
  });
  $('#side-nav').addEventListener('click', () => $('#sidebar').classList.remove('open'));

  /* ------------------------------------------------------------ router */
  async function route() {
    clearInterval(S.timer);
    Charts.hideTip();
    const hash = location.hash || '#dashboard';
    const [name, arg] = hash.slice(1).split('/');
    try {
      if (!S.M) S.M = await meta();
      if (!S.varieties.length) S.varieties = (await api('/varieties')).items;
      S.summary = await A('/me/summary');
    } catch (e) { mount(view, html`<div class="empty"><strong>Yuklab bo'lmadi</strong>${e.message}</div>`); return; }
    renderSidebar(name === 'order' ? '#orders' : '#' + name);
    window.scrollTo({ top: 0 });
    if (name === 'orders') return ordersView();
    if (name === 'new') return newOrderView();
    if (name === 'order') return orderDetailView(Number(arg));
    return dashboardView();
  }
  window.addEventListener('hashchange', route);

  /* ------------------------------------------------------------ dashboard */
  async function dashboardView() {
    const s = S.summary;
    mount(view, html`
      <div class="topbar">
        <div><h1>Salom, ${user.name.split(' ')[0]}</h1><p>${user.company || 'Mijoz hisobi'} · buyurtmalaringiz xulosasi</p></div>
        <a class="btn btn-primary" href="#new">${icon('plus', 17)}Yangi buyurtma</a>
      </div>
      <div class="kpis">
        <div class="kpi lead"><div class="k-label">${icon('list', 16)}Buyurtmalar soni</div><div class="k-value">${fmt.int(s.orders)}</div><div class="k-sub">${s.active} faol · ${s.delivered} yetkazilgan</div></div>
        <div class="kpi"><div class="k-label">${icon('scale', 16)}Jami hajm</div><div class="k-value">${fmt.int(s.kg)} kg</div><div class="k-sub">${fmt.int(s.boxes)} quti</div></div>
        <div class="kpi"><div class="k-label">${icon('dollar', 16)}Xarid summasi</div><div class="k-value">${fmt.usd(s.spent, 0)}</div><div class="k-sub">${s.orders ? `o'rtacha ${fmt.usd(s.spent / s.orders, 0)} / buyurtma` : 'hali buyurtma yo\'q'}</div></div>
        <div class="kpi"><div class="k-label">${icon('grape', 16)}Xarid qilingan navlar</div><div class="k-value">${s.by_variety.length}</div><div class="k-sub">${S.varieties.length} ta navdan</div></div>
      </div>
      <div class="grid-7-5">
        <section class="panel"><div class="panel-head"><div><h3>Qaysi navlarni xarid qildingiz</h3><p>Jami hajm, kg</p></div></div><div id="by-variety"></div></section>
        <section class="panel"><div class="panel-head"><div><h3>Oylik buyurtma hajmi</h3><p>So'nggi 12 oy, kg</p></div></div><div id="monthly"></div></section>
      </div>
      <section class="panel"><div class="panel-head"><div><h3>Faol buyurtmalar</h3><p>Yo'ldagi va tayyorlanayotgan yuklar</p></div><a class="btn btn-ghost btn-sm" href="#orders">Hammasi</a></div><div id="active"></div></section>`);

    Charts.hbars($('#by-variety'), {
      rows: s.by_variety.map((v) => ({ label: v.name, dot: v.color_hex, value: v.kg, display: fmt.kg(v.kg), sub: `${v.orders} ta` })),
      emptyText: "Hali buyurtma bermagansiz. Birinchi buyurtmadan keyin bu yerda navlar bo'yicha hisobot paydo bo'ladi.",
    });
    const mHost = $('#monthly');
    if (s.monthly.length) {
      Charts.columns(mHost, { labels: s.monthly.map((m) => m.label), series: [{ name: 'Hajm (kg)', color: Charts.COLORS.out, values: s.monthly.map((m) => m.kg) }], fmtValue: fmt.kg, height: 240, labelMax: true, ariaLabel: 'Oylik buyurtma hajmi' });
      Charts.watch(mHost);
    } else mount(mHost, html`<div class="empty">Ma'lumot hali yo'q</div>`);

    const orders = (await A('/orders?status=active')).items;
    mount($('#active'), orders.length ? orderCards(orders) : html`<div class="empty"><strong>Hozir faol buyurtma yo'q</strong>Yangi buyurtma bering — yetib borish sanasini oldindan ko'rasiz.<br><br><a class="btn btn-primary btn-sm" href="#new">Buyurtma berish</a></div>`);
  }

  function orderCards(orders) {
    return html`<div class="table-scroll"><table class="table"><tbody>${orders.map((o) => html`
      <tr class="click" data-open="${o.id}">
        <td><span class="code">${o.code}</span><span class="sub">${fmt.dateShort(o.created_at)}</span></td>
        <td>${o.city}, ${o.country_name}<span class="sub">${o.items_summary.map((i) => i.name).join(', ')}</span></td>
        <td>${statusBadge(o.status, o.status_label)}</td>
        <td style="min-width:120px"><div class="mini-progress" style="width:100%"><i style="width:${o.progress}%"></i></div><span class="sub">${o.progress}%</span></td>
        <td class="right">${fmt.range(o.eta_from, o.eta_to)}<span class="sub">taxminiy yetib borish</span></td>
      </tr>`)}</tbody></table></div>`;
  }
  view.addEventListener('click', (e) => {
    const tr = e.target.closest('[data-open]');
    if (tr) location.hash = `#order/${tr.dataset.open}`;
  });

  /* ------------------------------------------------------------ buyurtmalar ro'yxati */
  async function ordersView() {
    mount(view, html`
      <div class="topbar"><div><h1>Buyurtmalarim</h1><p>Barcha buyurtmalar va ularning holati</p></div><a class="btn btn-primary" href="#new">${icon('plus', 17)}Yangi buyurtma</a></div>
      <section class="panel">
        <div class="toolbar"><label class="sr-only" for="o-status">Holat</label>
          <select class="select" id="o-status"><option value="all">Barcha holatlar</option><option value="active">Faol</option>
            ${['new', 'packing', 'customs', 'in_transit', 'delivered', 'cancelled'].map((k) => html`<option value="${k}">${UG.STATUS_LABEL[k]}</option>`)}</select></div>
        <div id="orders-list"><div class="skeleton" style="height:200px"></div></div>
      </section>`);
    const load = async () => {
      const list = (await A(`/orders?status=${$('#o-status').value}`)).items;
      mount($('#orders-list'), list.length ? html`<div class="table-scroll"><table class="table">
        <thead><tr><th>Kod</th><th>Yo'nalish</th><th>Navlar</th><th class="right">Hajm</th><th class="right">Summa</th><th>Holat</th><th>To'lov</th><th>Yetib borish</th></tr></thead>
        <tbody>${list.map((o) => html`<tr class="click" data-open="${o.id}">
          <td><span class="code">${o.code}</span><span class="sub">${fmt.date(o.created_at)}</span></td>
          <td>${o.city}<span class="sub">${o.country_name} · ${o.mode === 'air' ? 'avia' : 'avto'}</span></td>
          <td>${o.items_summary.map((i) => i.name).join(', ')}</td>
          <td class="right num">${fmt.int(o.total_kg)} kg<span class="sub">${fmt.int(o.total_boxes)} quti</span></td>
          <td class="right num"><b>${fmt.usd(o.total, 0)}</b></td>
          <td>${statusBadge(o.status, o.status_label)}</td>
          <td>${payBadge(o.payment_status, o.payment_status_label)}</td>
          <td>${o.status === 'delivered' ? fmt.date(o.delivered_at) : o.status === 'cancelled' ? '—' : fmt.range(o.eta_from, o.eta_to)}</td></tr>`)}</tbody></table></div>`
        : html`<div class="empty"><strong>Buyurtma topilmadi</strong>Tanlangan holat bo'yicha buyurtma yo'q.</div>`);
    };
    $('#o-status').addEventListener('change', load);
    load().catch((e) => toast(e.message, 'error'));
  }

  /* ------------------------------------------------------------ yangi buyurtma */
  const bestDefault = (list) => list.find((v) => v.name === 'Husayni') || list.reduce((a, b) => (b.stock_kg > a.stock_kg ? b : a));

  function newOrderView() {
    const draft = store.get('ug_draft'); store.del('ug_draft');
    const available = S.varieties.filter((v) => v.stock_status !== 'out');
    if (!available.length) { mount(view, html`<div class="empty"><strong>Hozir omborda uzum yo'q</strong>Iltimos, keyinroq qayta urinib ko'ring.</div>`); return; }
    const st = {
      lines: draft?.items?.length ? draft.items.map((i) => ({ ...i })) : [{ variety_id: bestDefault(available).id, pack_type: 'box10', boxes: 100 }],
      country: draft?.country_code || user.country && S.M.countries.find((c) => c.name.toLowerCase() === user.country.toLowerCase())?.code || 'RU',
      mode: draft?.mode || 'truck',
    };
    const countryObj = () => S.M.countries.find((c) => c.code === st.country);

    mount(view, html`
      <div class="topbar"><div><h1>Yangi buyurtma</h1><p>Bir nechta navni bitta buyurtmaga qo'shishingiz mumkin</p></div></div>
      <form class="order-layout" id="order-form" novalidate>
        <div class="stack-lg">
          <section class="panel"><div class="panel-head"><div><h3>Uzum navlari</h3><p>Nav, qadoq turi va qutilar soni</p></div></div>
            <div id="lines"></div>
            <button type="button" class="btn btn-ghost btn-sm" id="add-line" style="margin-top:12px">${icon('plus', 15)}Yana nav qo'shish</button></section>

          <section class="panel"><div class="panel-head"><div><h3>Yetkazib berish</h3><p>Qayerga va qanday yetkazamiz</p></div></div>
            <div class="form-grid">
              <div class="field"><label for="f-country">Davlat</label><select class="select" id="f-country">${S.M.countries.map((c) => html`<option value="${c.code}" ${c.code === st.country ? 'selected' : ''}>${c.name} (${c.hub})</option>`)}</select></div>
              <div class="field"><span class="label" id="lbl-mode">Transport</span><div class="seg" role="radiogroup" aria-labelledby="lbl-mode">${S.M.modes.map((m) => html`<label><input type="radio" name="mode" value="${m.id}"><span>${icon(m.id === 'air' ? 'plane' : 'truck', 16)}${m.id === 'air' ? 'Avia (tezkor)' : 'Avto (fura)'}</span></label>`)}</div></div>
              <div class="field"><label for="f-city">Shahar</label><input class="input" id="f-city" autocomplete="address-level2" placeholder="Masalan, Moskva"></div>
              <div class="field"><label for="f-address">Aniq manzil</label><input class="input" id="f-address" autocomplete="street-address" placeholder="Ko'cha, bino, ombor"></div>
              <div class="field"><label for="f-contact">Aloqa shaxsi</label><input class="input" id="f-contact" value="${user.name}"></div>
              <div class="field"><label for="f-phone">Telefon</label><input class="input" id="f-phone" type="tel" value="${user.phone}"></div>
            </div></section>

          <section class="panel"><div class="panel-head"><div><h3>To'lov va izoh</h3></div></div>
            <div class="form-grid">
              <div class="field"><label for="f-company">Kompaniya nomi (invoysda)</label><input class="input" id="f-company" value="${user.company}"></div>
              <div class="field"><label for="f-pay">To'lov usuli</label><select class="select" id="f-pay">${S.M.payment_methods.map((p) => html`<option value="${p.key}">${p.label}</option>`)}</select></div>
              <div class="field span-2"><label for="f-notes">Izoh <span class="muted">(ixtiyoriy)</span></label><textarea class="textarea" id="f-notes" maxlength="500" placeholder="Masalan: yetkazish soat 9:00–12:00 oralig'ida"></textarea></div>
            </div></section>
        </div>

        <aside class="panel sticky" aria-live="polite"><h3 style="margin-bottom:12px">Buyurtma xulosasi</h3>
          <div id="summary"><div class="skeleton" style="height:260px"></div></div>
          <div class="form-error" id="form-error" hidden role="alert" style="margin-top:12px"></div>
          <button class="btn btn-accent btn-block" type="submit" id="submit" style="margin-top:14px" disabled>Buyurtmani tasdiqlash</button>
          <p class="hint" style="margin-top:10px">Narx, ombor qoldig'i va muddat tasdiqlash vaqtida server tomonidan qayta tekshiriladi.</p>
        </aside>
      </form>`);

    const linesHost = $('#lines');
    function renderLines() {
      mount(linesHost, html`${st.lines.map((l, i) => html`
        <div class="line-item">
          <div class="field"><label for="ln-v-${i}">Uzum navi</label>
            <select class="select" id="ln-v-${i}" data-i="${i}" data-f="variety_id">${S.varieties.map((v) => html`<option value="${v.id}" ${v.id === l.variety_id ? 'selected' : ''} ${v.stock_status === 'out' ? 'disabled' : ''}>${v.name} — ${fmt.usd2(v.price_usd)}/kg</option>`)}</select>
            <span class="hint" id="ln-h-${i}">Omborda: ${fmt.int(S.varieties.find((v) => v.id === l.variety_id)?.stock_kg || 0)} kg</span></div>
          <div class="field"><label for="ln-p-${i}">Qadoq</label>
            <select class="select" id="ln-p-${i}" data-i="${i}" data-f="pack_type">${S.M.packs.map((p) => html`<option value="${p.id}" ${p.id === l.pack_type ? 'selected' : ''}>${p.kg} kg · ${p.id === 'box5' ? 'yevro-yashik' : 'karton'}</option>`)}</select></div>
          <div class="field"><label for="ln-b-${i}">Qutilar</label>
            <input class="input" id="ln-b-${i}" type="number" min="1" max="5000" inputmode="numeric" value="${l.boxes}" data-i="${i}" data-f="boxes"></div>
          <button type="button" class="btn btn-ghost btn-icon" data-rm="${i}" aria-label="Qatorni o'chirish" ${st.lines.length === 1 ? 'disabled' : ''}>${icon('x', 18)}</button>
        </div>`)}`);
    }
    function syncMode() {
      const c = countryObj();
      $$('input[name="mode"]', view).forEach((r) => { r.disabled = (r.value === 'truck' && !c.truck_ok) || (r.value === 'air' && !c.air_ok); });
      if ((st.mode === 'truck' && !c.truck_ok) || (st.mode === 'air' && !c.air_ok)) st.mode = c.truck_ok ? 'truck' : 'air';
      $$('input[name="mode"]', view).forEach((r) => { r.checked = r.value === st.mode; });
    }
    renderLines(); syncMode();

    const validLines = () => st.lines.filter((l) => l.variety_id && Number.isInteger(l.boxes) && l.boxes >= 1);
    let seq = 0, lastQuote = null;
    async function requote() {
      const mine = ++seq, items = validLines();
      const sum = $('#summary'), btn = $('#submit');
      if (!items.length) { mount(sum, html`<div class="empty" style="padding:20px 0">Qutilar sonini kiriting</div>`); btn.disabled = true; return; }
      try {
        const q = await api('/quote', { method: 'POST', body: { items, country_code: st.country, mode: st.mode } });
        if (mine !== seq) return;
        lastQuote = q; renderSummary(q); btn.disabled = !q.stock_ok;
      } catch (e) { if (mine !== seq) return; lastQuote = null; mount(sum, html`<div class="form-error">${e.message}</div>`); btn.disabled = true; }
    }
    const requoteSoon = debounce(requote, 250);

    function renderSummary(q) {
      const p = q.price, t = q.totals, e = q.eta;
      mount($('#summary'), html`
        ${q.lines.map((l) => html`<div class="summary-line"><span><i class="dot" style="background:${l.color_hex}"></i> ${l.variety_name} · ${l.boxes}×${l.box_kg} kg</span><span class="num">${fmt.usd(l.line_total, 2)}</span></div>`)}
        ${p.discount ? html`<div class="summary-line disc"><span>Hajm chegirmasi ${fmt.num(p.discount_pct)}%</span><span class="num">−${fmt.usd(p.discount, 2)}</span></div>` : ''}
        <div class="summary-line"><span>Qadoq</span><span class="num">${fmt.usd(p.packaging, 2)}</span></div>
        <div class="summary-line"><span>Yuk haqi (${q.mode === 'air' ? 'avia' : 'avto'}, ${fmt.int(q.distance_km)} km)</span><span class="num">${fmt.usd(p.freight, 2)}</span></div>
        <div class="summary-line"><span>Sug'urta</span><span class="num">${fmt.usd(p.insurance, 2)}</span></div>
        <div class="summary-line"><span>Eksport hujjatlari</span><span class="num">${fmt.usd(p.docs_fee, 2)}</span></div>
        <div class="summary-line total"><span>Jami</span><span class="num">${fmt.usd(p.total, 2)}</span></div>
        <div class="summary-eta">${icon('calendar', 26)}<div><small class="ink-2">Taxminiy yetib borish</small><strong>${fmt.range(e.date_from, e.date_to)}</strong><small class="ink-2">${e.days_min}–${e.days_max} kun · ${fmt.int(t.net_kg)} kg · ${t.pallets} pallet</small></div></div>
        ${q.warnings.map((w) => html`<div class="q-note" style="margin-top:8px;padding:9px 12px;border-radius:8px;background:var(--amber-l);color:var(--amber);font-size:.85rem">${w}</div>`)}
        ${q.next_discount ? html`<div style="margin-top:8px;padding:9px 12px;border-radius:8px;background:var(--grape-l);color:var(--grape-d);font-size:.85rem">Yana ${fmt.int(q.next_discount.missing_kg)} kg qo'shsangiz, chegirma ${fmt.num(q.next_discount.percent)}% bo'ladi.</div>` : ''}`);
    }

    linesHost.addEventListener('change', (e) => {
      const f = e.target.dataset.f; if (!f) return;
      const l = st.lines[Number(e.target.dataset.i)];
      l[f] = f === 'boxes' ? parseInt(e.target.value, 10) : f === 'variety_id' ? Number(e.target.value) : e.target.value;
      if (f === 'variety_id') { const h = $(`#ln-h-${e.target.dataset.i}`); if (h) h.textContent = `Omborda: ${fmt.int(S.varieties.find((v) => v.id === l.variety_id)?.stock_kg || 0)} kg`; }
      requote();
    });
    linesHost.addEventListener('input', (e) => {
      if (e.target.dataset.f !== 'boxes') return;
      st.lines[Number(e.target.dataset.i)].boxes = parseInt(e.target.value, 10);
      requoteSoon();
    });
    linesHost.addEventListener('click', (e) => {
      const rm = e.target.closest('[data-rm]');
      if (rm && st.lines.length > 1) { st.lines.splice(Number(rm.dataset.rm), 1); renderLines(); requote(); }
    });
    $('#add-line').addEventListener('click', () => {
      const used = new Set(st.lines.map((l) => l.variety_id));
      const next = available.find((v) => !used.has(v.id)) || available[0];
      st.lines.push({ variety_id: next.id, pack_type: 'box10', boxes: 50 });
      renderLines(); requote();
    });
    $('#f-country').addEventListener('change', (e) => { st.country = e.target.value; syncMode(); requote(); });
    $$('input[name="mode"]', view).forEach((r) => r.addEventListener('change', () => { st.mode = r.value; requote(); }));
    requote();

    $('#order-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const err = $('#form-error'); err.hidden = true;
      const body = {
        items: validLines(), country_code: st.country, mode: st.mode,
        city: $('#f-city').value, address: $('#f-address').value, contact_name: $('#f-contact').value,
        contact_phone: $('#f-phone').value, company: $('#f-company').value, payment_method: $('#f-pay').value, notes: $('#f-notes').value,
      };
      await withBusy($('#submit'), async () => {
        try {
          const { order } = await A('/orders', { method: 'POST', body });
          toast(`Buyurtma ${order.code} qabul qilindi`, 'success');
          location.hash = `#order/${order.id}`;
        } catch (ex) {
          err.hidden = false;
          err.textContent = ex.details?.length ? `${ex.message}: ${ex.details.map((d) => `«${d.name}» — mavjud ${d.available_kg} kg`).join('; ')}` : ex.message;
          err.scrollIntoView({ block: 'nearest' });
        }
      });
    });
  }

  /* ------------------------------------------------------------ buyurtma tafsiloti */
  async function orderDetailView(id) {
    let order;
    try { order = (await A(`/orders/${id}`)).order; }
    catch (e) { mount(view, html`<div class="empty"><strong>Buyurtma topilmadi</strong>${e.message}<br><br><a class="btn btn-primary btn-sm" href="#orders">Buyurtmalarga qaytish</a></div>`); return; }
    draw(order);
    if (['new', 'packing', 'customs', 'in_transit'].includes(order.status)) {
      S.timer = setInterval(async () => {
        try { const fresh = (await A(`/orders/${id}`, { redirect: false })).order; draw(fresh); } catch { /* keyingi urinishda */ }
      }, 30000);
    }
  }

  function draw(o) {
    const docsOk = o.status !== 'cancelled';
    mount(view, html`
      <a href="#orders" class="hint" style="display:inline-block;margin-bottom:10px">← Buyurtmalarga qaytish</a>
      <div class="topbar">
        <div><h1>${o.code}</h1><p>${o.city}, ${o.country_name} · ${fmt.date(o.created_at)} · ${o.mode === 'air' ? 'Aviayuk' : 'Sovutgichli fura'}</p></div>
        <div class="row wrap-row">
          ${payBadge(o.payment_status, o.payment_status_label)}
          ${docsOk ? html`<a class="btn btn-grape btn-sm" target="_blank" rel="noopener" href="/document.html?order=${o.id}&type=invoice">${icon('file', 16)}Commercial Invoice</a>
            <a class="btn btn-ghost btn-sm" target="_blank" rel="noopener" href="/document.html?order=${o.id}&type=packing-list">${icon('package', 16)}Packing List</a>` : ''}
          ${o.can_cancel ? html`<button class="btn btn-danger btn-sm" id="cancel-order">Bekor qilish</button>` : ''}
        </div>
      </div>
      <section class="panel" style="margin-bottom:18px"><div class="panel-head"><div><h3>Buyurtma holati</h3><p>Har 30 soniyada yangilanadi</p></div></div>
        ${window.Tracker.render(o.tracking, { events: o.events })}</section>
      <div class="detail-grid">
        <section class="panel"><div class="panel-head"><h3>Tarkibi</h3></div>
          <div class="table-scroll"><table class="table"><thead><tr><th>Nav</th><th>Qadoq</th><th class="right">Quti</th><th class="right">kg</th><th class="right">$/kg</th><th class="right">Summa</th></tr></thead>
            <tbody>${o.items.map((i) => html`<tr><td><b>${i.variety_name}</b></td><td>${i.box_kg} kg</td><td class="right num">${fmt.int(i.boxes)}</td><td class="right num">${fmt.int(i.kg)}</td><td class="right num">${fmt.usd2(i.unit_price)}</td><td class="right num">${fmt.usd(i.line_total, 2)}</td></tr>`)}</tbody>
            <tfoot><tr><td colspan="2">Jami</td><td class="right num">${fmt.int(o.total_boxes)}</td><td class="right num">${fmt.int(o.total_kg)}</td><td></td><td class="right num">${fmt.usd(o.subtotal, 2)}</td></tr></tfoot></table></div>
          <div style="margin-top:16px">
            ${o.discount ? html`<div class="summary-line disc"><span>Hajm chegirmasi ${fmt.num(o.discount_pct)}%</span><span class="num">−${fmt.usd(o.discount, 2)}</span></div>` : ''}
            <div class="summary-line"><span>Qadoq</span><span class="num">${fmt.usd(o.packaging_cost, 2)}</span></div>
            <div class="summary-line"><span>Yuk haqi</span><span class="num">${fmt.usd(o.freight_cost, 2)}</span></div>
            <div class="summary-line"><span>Sug'urta</span><span class="num">${fmt.usd(o.insurance_cost, 2)}</span></div>
            <div class="summary-line"><span>Eksport hujjatlari</span><span class="num">${fmt.usd(o.docs_fee, 2)}</span></div>
            <div class="summary-line total"><span>Jami</span><span class="num">${fmt.usd(o.total, 2)}</span></div></div></section>
        <section class="panel"><div class="panel-head"><h3>Ma'lumotlar</h3></div>
          <dl class="kv">
            <dt>Qabul qiluvchi</dt><dd>${o.company || '—'}</dd>
            <dt>Aloqa shaxsi</dt><dd>${o.contact_name}<br>${o.contact_phone}</dd>
            <dt>Manzil</dt><dd>${o.address}, ${o.city}, ${o.country_name}</dd>
            <dt>Shartnoma</dt><dd>${o.incoterm} (yetkazib berish bilan)</dd>
            <dt>To'lov usuli</dt><dd>${o.payment_method_label}</dd>
            <dt>Og'irlik</dt><dd>Sof ${fmt.int(o.total_kg)} kg · yalpi ${fmt.int(o.gross_kg)} kg</dd>
            <dt>Pallet / hajm</dt><dd>${o.pallets} pallet · ${fmt.num(o.volume_m3)} m³</dd>
            ${o.notes ? html`<dt>Izoh</dt><dd>${o.notes}</dd>` : ''}
          </dl></section>
      </div>`);
    const cancel = $('#cancel-order');
    if (cancel) cancel.addEventListener('click', async () => {
      if (!(await confirmDialog('Buyurtmani bekor qilasizmi?', `${o.code} bekor qilinadi va mahsulot omborga qaytariladi.`, 'Ha, bekor qilish', true))) return;
      try { const r = await A(`/orders/${o.id}/cancel`, { method: 'POST' }); toast('Buyurtma bekor qilindi', 'success'); draw(r.order); S.summary = await A('/me/summary'); renderSidebar('#orders'); }
      catch (e) { toast(e.message, 'error'); }
    });
  }

  route();
})();
