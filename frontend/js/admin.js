/* UzGrape — administrator paneli: KPI, buyurtmalar, ombor (kirdi-chiqdi), hisobotlar, talab, mijozlar */
(function () {
  'use strict';
  const { html, raw, mount, $, $$, api, fmt, icon, statusBadge, payBadge, toast, modal, confirmDialog, withBusy, debounce, meta, session } = UG;

  const sess = session('admin').get();
  if (!sess?.token) { location.replace('/admin-login.html?next=' + encodeURIComponent(location.pathname + location.hash)); return; }
  const user = sess.user;

  mount($('#m-mark'), UG.brandMark()); mount($('#s-mark'), UG.brandMark());
  $('#m-mark svg').style.cssText = 'width:26px;height:26px'; $('#s-mark svg').style.cssText = 'width:30px;height:30px';
  mount($('#menu-btn'), icon('menu', 20));

  const view = $('#view');
  const A = (path, opts = {}) => api(path, { role: 'admin', ...opts });
  const S = { M: null, kpis: null, year: new Date().getFullYear(), an: null };
  const KIND_LABEL = { harvest: 'Fermerlardan xarid', import: 'Import', export: 'Eksport buyurtma', return: 'Bekor qilingan buyurtma', adjust: 'Tuzatish', waste: 'Brak / yo\'qotish' };

  /* ------------------------------------------------------------ yon panel */
  function renderSidebar(current) {
    const items = [
      ['#overview', 'home', 'Boshqaruv'],
      ['#orders', 'list', 'Buyurtmalar', S.kpis?.active_contracts],
      ['#inventory', 'warehouse', 'Ombor: kirdi-chiqdi'],
      ['#reports', 'chart', 'Hisobotlar va talab'],
      ['#customers', 'users', 'Mijozlar'],
    ];
    mount($('#side-nav'), html`${items.map(([href, ic, label, count]) => html`
      <a href="${href}" ${current === href ? raw('aria-current="page"') : ''}>${icon(ic, 19)}<span>${label}</span>${count ? html`<span class="count">${count}</span>` : ''}</a>`)}
      <a href="/">${icon('globe', 19)}<span>Ochiq sayt</span></a>`);
    mount($('#side-foot'), html`<strong>${user.name}</strong><span>${user.email}</span>
      <button class="btn btn-ghost btn-sm" id="logout">${icon('logout', 16)}Chiqish</button>`);
    $('#logout').addEventListener('click', () => { session('admin').clear(); location.href = '/admin-login.html'; });
  }
  $('#menu-btn').addEventListener('click', () => { const o = $('#sidebar').classList.toggle('open'); $('#menu-btn').setAttribute('aria-expanded', o); });
  $('#side-nav').addEventListener('click', () => $('#sidebar').classList.remove('open'));

  /* ------------------------------------------------------------ yordamchilar */
  const delta = (pct) => {
    if (pct === null || pct === undefined) return '';
    const cls = pct > 0.5 ? 'up' : pct < -0.5 ? 'down' : 'flat';
    return html`<span class="delta ${cls}">${icon(pct > 0.5 ? 'arrowup' : pct < -0.5 ? 'arrowdown' : 'minus', 12)}${fmt.pct(pct).replace('+', '')}</span>`;
  };
  const kpi = (label, ic, value, sub, lead = false) => html`<div class="kpi ${lead ? 'lead' : ''}"><div class="k-label">${icon(ic, 16)}${label}</div><div class="k-value">${value}</div><div class="k-sub">${sub}</div></div>`;
  const levelBadge = (v) => html`<span class="badge badge-${v.level === 'low' ? 'lowdemand' : v.level}">${v.level_label}</span>`;
  const yearSelect = (id, years, current) => html`<label class="sr-only" for="${id}">Yil</label><select class="select" id="${id}" style="width:auto;min-width:110px;min-height:38px;padding-top:4px;padding-bottom:4px">${years.map((y) => html`<option value="${y}" ${y === current ? 'selected' : ''}>${y}</option>`)}</select>`;

  function togglePanel(root, drawChart, drawTable) {
    const tabs = $$('.tabs button', root), host = $('.chart-host', root);
    const show = (v) => { tabs.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === v))); if (v === 'chart') drawChart(host); else drawTable(host); };
    tabs.forEach((b) => b.addEventListener('click', () => show(b.dataset.v)));
    show('chart');
  }
  const tabsHtml = html`<div class="tabs" role="group" aria-label="Ko'rinish"><button type="button" data-v="chart" aria-pressed="true">Grafik</button><button type="button" data-v="table" aria-pressed="false">Jadval</button></div>`;

  async function loadCore(year) {
    const [kpis, an] = await Promise.all([A('/admin/kpis'), A(`/admin/analytics?year=${year}`)]);
    S.kpis = kpis; S.an = an; S.year = an.year;
  }

  /* ------------------------------------------------------------ router */
  async function route() {
    Charts.hideTip();
    const hash = location.hash || '#overview';
    const name = hash.slice(1).split('/')[0];
    try {
      if (!S.M) S.M = await meta();
      await loadCore(S.year);
    } catch (e) { mount(view, html`<div class="empty"><strong>Yuklab bo'lmadi</strong>${e.message}</div>`); return; }
    renderSidebar('#' + name);
    window.scrollTo({ top: 0 });
    ({ orders: ordersView, inventory: inventoryView, reports: reportsView, customers: customersView }[name] || overviewView)();
  }
  window.addEventListener('hashchange', route);

  /* ============================================================ BOSHQARUV */
  async function overviewView() {
    const k = S.kpis, an = S.an, d = an.demand;
    mount(view, html`
      <div class="topbar"><div><h1>Boshqaruv</h1><p>Oldi-sotdi, ombor va talab bir ko'rinishda</p></div>
        <button class="btn btn-ghost btn-sm" id="refresh">${icon('refresh', 16)}Yangilash</button></div>
      <div class="kpis">
        ${kpi('Umumiy tushum', 'dollar', fmt.usd(k.revenue, 0), html`Shu oy ${fmt.usd(k.month_revenue, 0)} <span title="O'tgan oyning xuddi shu kunlariga nisbatan">${delta(k.month_change_pct)}</span>`, true)}
        ${kpi('Eksport qilingan hajm', 'scale', `${fmt.int(k.export_kg)} kg`, `${fmt.int(k.delivered_kg)} kg yetkazilgan`)}
        ${kpi('Faol shartnomalar', 'file', fmt.int(k.active_contracts), `${k.in_transit} tasi yo'lda`)}
        ${kpi('Ombor qoldig\'i', 'warehouse', `${fmt.int(k.stock_kg)} kg`, `${fmt.usd(k.stock_value, 0)} qiymatida${k.low_stock_count ? ` · ${k.low_stock_count} nav kam` : ''}`)}
      </div>
      <div class="kpis small">
        ${kpi("To'langan tushum", 'checkc', fmt.usd(k.paid_revenue, 0), `${Math.round((k.paid_revenue / (k.revenue || 1)) * 100)}% tushumdan`)}
        ${kpi('Tovar foydasi', 'trend', fmt.usd(k.goods_margin, 0), 'sotuv − tannarx')}
        ${kpi('Mijozlar', 'users', fmt.int(k.customers), `o'rtacha buyurtma ${fmt.usd(k.avg_order_value, 0)}`)}
        ${kpi('Kirim (xarid + import)', 'package', `${fmt.int(k.inbound_kg)} kg`, `shundan import ${fmt.int(k.imported_kg)} kg`)}
      </div>
      <div class="grid-7-5">
        <section class="panel" id="p-rev"><div class="panel-head"><div><h3>Oylik savdo dinamikasi</h3><p>Tushum, $ · ${S.year}-yil</p></div><div class="row">${yearSelect('ov-year', an.years, S.year)}${tabsHtml}</div></div><div class="chart-host"></div></section>
        <section class="panel"><div class="panel-head"><div><h3>Uzumga talab</h3><p>So'nggi 30 kunda buyurtma qilingan, kg</p></div>${delta(d.trend_pct)}</div><div id="demand-bars"></div></section>
      </div>
      <div class="grid-7-5">
        <section class="panel" id="p-flow"><div class="panel-head"><div><h3>Kirdi va chiqdi</h3><p>Ombor harakati, kg · ${S.year}-yil</p></div>${tabsHtml}</div><div class="chart-host"></div></section>
        <section class="panel"><div class="panel-head"><h3>Diqqat talab qiladi</h3></div><div id="alerts"></div></section>
      </div>
      <section class="panel"><div class="panel-head"><div><h3>So'nggi buyurtmalar</h3></div><a class="btn btn-ghost btn-sm" href="#orders">Hammasi</a></div><div id="recent"><div class="skeleton" style="height:180px"></div></div></section>`);

    $('#refresh').addEventListener('click', route);
    $('#ov-year').addEventListener('change', async (e) => { S.year = Number(e.target.value); await route(); });

    const m = an.monthly;
    togglePanel($('#p-rev'),
      (h) => { Charts.columns(h, { labels: m.map((x) => x.label), series: [{ name: 'Tushum', color: Charts.COLORS.out, values: m.map((x) => x.revenue) }], fmtValue: (v) => fmt.usd(v, 0), height: 270, labelMax: true, ariaLabel: `${S.year}-yil oylik tushum` }); Charts.watch(h); },
      (h) => Charts.table(h, { head: ['Oy', 'Buyurtma', 'Tushum'], rows: m.map((x) => [x.label, fmt.int(x.orders), fmt.usd(x.revenue, 0)]) }));
    togglePanel($('#p-flow'),
      (h) => { Charts.columns(h, { labels: m.map((x) => x.label), series: [{ name: 'Chiqdi (eksport)', color: Charts.COLORS.out, values: m.map((x) => x.export_kg) }, { name: 'Kirdi (xarid + import)', color: Charts.COLORS.in, values: m.map((x) => x.inbound_kg) }], fmtValue: fmt.kg, height: 270, ariaLabel: 'Kirdi va chiqdi' }); Charts.watch(h); },
      (h) => Charts.table(h, { head: ['Oy', 'Chiqdi, kg', 'Kirdi, kg'], rows: m.map((x) => [x.label, fmt.int(x.export_kg), fmt.int(x.inbound_kg)]) }));

    Charts.hbars($('#demand-bars'), { rows: d.varieties.slice(0, 9).map((v) => ({ label: v.name, dot: v.color_hex, value: v.kg_30, display: fmt.kg(v.kg_30) })), emptyText: "So'nggi 30 kunda buyurtma bo'lmagan" });

    // Ogohlantirishlar
    const newOrders = (await A('/admin/orders?status=new')).items;
    const low = d.varieties.filter((v) => v.stock_kg <= v.min_stock_kg);
    const tight = d.varieties.filter((v) => v.level === 'high' && v.days_of_cover !== null && v.days_of_cover < 20 && v.stock_kg > v.min_stock_kg);
    const alerts = [
      ...newOrders.length ? [html`<div class="alert">${icon('file', 18)}<span><b>${newOrders.length} ta yangi buyurtma</b> qabul qilinishini kutmoqda</span></div>`] : [],
      ...low.map((v) => html`<div class="alert danger">${icon('alert', 18)}<span><b>${v.name}</b>: qoldiq ${fmt.int(v.stock_kg)} kg (minimal ${fmt.int(v.min_stock_kg)} kg). Yangi hosil kirim qiling.</span></div>`),
      ...tight.map((v) => html`<div class="alert">${icon('clock', 18)}<span><b>${v.name}</b>: talab yuqori, zaxira taxminan ${v.days_of_cover} kunga yetadi</span></div>`),
    ];
    mount($('#alerts'), alerts.length ? html`<div class="alert-list">${alerts}</div>` : html`<div class="empty"><strong>Hammasi joyida</strong>Hozir e'tibor talab qiladigan holat yo'q.</div>`);

    const recent = (await A('/admin/orders?limit=8')).items;
    mount($('#recent'), ordersTable(recent));
  }

  /* ============================================================ BUYURTMALAR */
  function ordersTable(list) {
    if (!list.length) return html`<div class="empty"><strong>Buyurtma topilmadi</strong>Qidiruv yoki filtrni o'zgartiring.</div>`;
    return html`<div class="table-scroll"><table class="table">
      <thead><tr><th>Kod</th><th>Mijoz</th><th>Yo'nalish</th><th class="right">Hajm</th><th class="right">Summa</th><th class="right">Foyda</th><th>Holat</th><th>To'lov</th></tr></thead>
      <tbody>${list.map((o) => html`<tr class="click" data-order="${o.id}">
        <td><span class="code">${o.code}</span><span class="sub">${fmt.date(o.created_at)}</span></td>
        <td>${o.company || o.customer_company || o.customer_name}<span class="sub">${o.customer_name}</span></td>
        <td>${o.city}<span class="sub">${o.country_name} · ${o.mode === 'air' ? 'avia' : 'avto'}</span></td>
        <td class="right num">${fmt.int(o.total_kg)} kg<span class="sub">${fmt.int(o.total_boxes)} quti</span></td>
        <td class="right num"><b>${fmt.usd(o.total, 0)}</b></td>
        <td class="right num">${o.margin !== undefined ? fmt.usd(o.margin, 0) : '—'}</td>
        <td>${statusBadge(o.status, o.status_label)}</td>
        <td>${payBadge(o.payment_status, o.payment_status_label)}</td></tr>`)}</tbody></table></div>`;
  }
  view.addEventListener('click', (e) => { const tr = e.target.closest('[data-order]'); if (tr) openOrder(Number(tr.dataset.order)); });

  async function ordersView() {
    mount(view, html`
      <div class="topbar"><div><h1>Buyurtmalar</h1><p>Holatni yangilash, to'lovni belgilash va hujjatlarni shakllantirish</p></div>
        <button class="btn btn-ghost btn-sm" id="csv">${icon('download', 16)}CSV yuklab olish</button></div>
      <section class="panel">
        <div class="toolbar">
          <div class="search field"><span id="ic-s"></span><label class="sr-only" for="o-q">Qidirish</label><input class="input" id="o-q" type="search" placeholder="Kod, mijoz, davlat yoki shahar"></div>
          <label class="sr-only" for="o-status">Holat</label>
          <select class="select" id="o-status"><option value="all">Barcha holatlar</option><option value="active">Faol buyurtmalar</option>
            ${['new', 'packing', 'customs', 'in_transit', 'delivered', 'cancelled'].map((k) => html`<option value="${k}">${UG.STATUS_LABEL[k]}</option>`)}</select>
        </div>
        <div id="orders-list"><div class="skeleton" style="height:240px"></div></div>
      </section>`);
    mount($('#ic-s'), icon('search', 18));
    $('#ic-s').style.cssText = 'position:absolute;left:14px;top:50%;transform:translateY(-50%);color:var(--muted)';
    $('.toolbar .search').style.position = 'relative'; $('#o-q').style.paddingLeft = '42px';
    const load = async () => {
      const q = new URLSearchParams({ status: $('#o-status').value, q: $('#o-q').value.trim(), limit: '500' });
      try { mount($('#orders-list'), ordersTable((await A(`/admin/orders?${q}`)).items)); } catch (e) { toast(e.message, 'error'); }
    };
    $('#o-status').addEventListener('change', load);
    $('#o-q').addEventListener('input', debounce(load, 250));
    $('#csv').addEventListener('click', (e) => withBusy(e.currentTarget, async () => {
      try {
        const res = await A('/admin/export/orders.csv', { raw: true });
        const url = URL.createObjectURL(await res.blob());
        const a = Object.assign(document.createElement('a'), { href: url, download: 'buyurtmalar.csv' });
        document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
      } catch (err) { toast(err.message, 'error'); }
    }));
    load();
  }

  /* ---------------- buyurtma oynasi ---------------- */
  async function openOrder(id) {
    let o;
    try { o = (await A(`/admin/orders/${id}`)).order; } catch (e) { toast(e.message, 'error'); return; }
    const m = modal(html`<div id="om"></div>`, { wide: true, onClose: () => { if (S.dirty) { S.dirty = false; route(); } } });
    const paint = (order) => renderOrderModal($('#om', m.el), order, paint);
    paint(o);
  }

  function renderOrderModal(el, o, repaint) {
    const FLOW = ['new', 'packing', 'customs', 'in_transit', 'delivered'];
    const idx = FLOW.indexOf(o.status);
    const closed = o.status === 'delivered' || o.status === 'cancelled';
    const nextOptions = closed ? [] : FLOW.slice(idx);
    mount(el, html`
      <div class="modal-head"><div><h3>${o.code}</h3><p class="ink-2">${o.company || o.customer_company} · ${o.customer_name} · ${o.customer_email}</p></div>
        <div class="row">${statusBadge(o.status, o.status_label)}${payBadge(o.payment_status, o.payment_status_label)}<button class="btn btn-ghost btn-icon btn-sm" data-close aria-label="Yopish">${icon('x', 18)}</button></div></div>

      ${closed ? '' : html`<form class="panel" id="status-form" style="margin-bottom:16px;background:var(--bloom);border:0">
        <h3 style="margin-bottom:12px;font-size:1rem">Holatni yangilash</h3>
        <div class="form-grid" style="grid-template-columns:1fr 1fr 1fr auto;align-items:end">
          <div class="field"><label for="st-status">Yangi bosqich</label><select class="select" id="st-status">${nextOptions.map((k, i) => html`<option value="${k}" ${i === Math.min(1, nextOptions.length - 1) ? 'selected' : ''}>${UG.STATUS_LABEL[k]}${k === o.status ? ' (joriy: izoh qo\'shish)' : ''}</option>`)}</select></div>
          <div class="field"><label for="st-loc">Joylashuv</label><input class="input" id="st-loc" placeholder="Masalan: Orenburg" maxlength="120"></div>
          <div class="field"><label for="st-note">Izoh</label><input class="input" id="st-note" placeholder="Mijozga ko'rinadi" maxlength="300"></div>
          <button class="btn btn-primary" type="submit">Yangilash</button>
        </div></form>`}

      <div class="detail-grid" style="margin-bottom:16px">
        <section class="panel" style="padding:18px">${window.Tracker.render(o.tracking, { events: o.events })}</section>
        <div class="stack">
          <section class="panel" style="padding:18px"><h3 style="margin-bottom:12px;font-size:1rem">To'lov va hujjatlar</h3>
            <div class="row" style="margin-bottom:12px"><label class="sr-only" for="pay-status">To'lov holati</label>
              <select class="select" id="pay-status" style="min-height:38px">${Object.entries(UG.PAY_LABEL).map(([k, v]) => html`<option value="${k}" ${k === o.payment_status ? 'selected' : ''}>${v}</option>`)}</select>
              <button class="btn btn-ghost btn-sm" id="save-pay">Saqlash</button></div>
            ${o.status !== 'cancelled' ? html`<div class="doc-buttons">
              <a class="btn btn-grape btn-sm" target="_blank" rel="noopener" href="/document.html?order=${o.id}&type=invoice">${icon('file', 16)}Commercial Invoice</a>
              <a class="btn btn-ghost btn-sm" target="_blank" rel="noopener" href="/document.html?order=${o.id}&type=packing-list">${icon('package', 16)}Packing List</a></div>` : ''}
            ${o.status !== 'cancelled' && o.status !== 'delivered' ? html`<button class="btn btn-danger btn-sm" id="cancel" style="margin-top:12px">Buyurtmani bekor qilish</button>` : ''}</section>
          <section class="panel" style="padding:18px"><h3 style="margin-bottom:12px;font-size:1rem">Ma'lumotlar</h3>
            <dl class="kv"><dt>Manzil</dt><dd>${o.address}, ${o.city}, ${o.country_name}</dd><dt>Aloqa</dt><dd>${o.contact_name} · ${o.contact_phone}</dd>
              <dt>Transport</dt><dd>${o.mode === 'air' ? 'Aviayuk' : 'Sovutgichli fura'} · ${o.pallets} pallet</dd><dt>To'lov usuli</dt><dd>${o.payment_method_label}</dd>
              ${o.notes ? html`<dt>Izoh</dt><dd>${o.notes}</dd>` : ''}</dl></section>
        </div>
      </div>

      <section class="panel" style="padding:18px"><div class="table-scroll"><table class="table">
        <thead><tr><th>Nav</th><th>Qadoq</th><th class="right">Quti</th><th class="right">kg</th><th class="right">Sotuv $/kg</th><th class="right">Tannarx $/kg</th><th class="right">Summa</th></tr></thead>
        <tbody>${o.items.map((i) => html`<tr><td><b>${i.variety_name}</b></td><td>${i.box_kg} kg</td><td class="right num">${fmt.int(i.boxes)}</td><td class="right num">${fmt.int(i.kg)}</td><td class="right num">${fmt.usd2(i.unit_price)}</td><td class="right num">${fmt.usd2(i.unit_cost)}</td><td class="right num">${fmt.usd(i.line_total, 2)}</td></tr>`)}</tbody></table></div>
        <div class="row between wrap-row" style="margin-top:14px"><span class="ink-2">Chegirma ${fmt.usd(o.discount, 2)} · qadoq ${fmt.usd(o.packaging_cost, 2)} · yuk ${fmt.usd(o.freight_cost, 2)} · sug'urta ${fmt.usd(o.insurance_cost, 2)} · hujjat ${fmt.usd(o.docs_fee, 2)}</span>
          <span><span class="ink-2">Tovar foydasi ${fmt.usd(o.margin, 0)} · </span><b style="font-family:var(--font-display);font-size:1.3rem">Jami ${fmt.usd(o.total, 2)}</b></span></div></section>`);

    const form = $('#status-form', el);
    if (form) form.addEventListener('submit', async (e) => {
      e.preventDefault();
      await withBusy($('button[type=submit]', form), async () => {
        try {
          const r = await A(`/admin/orders/${o.id}/status`, { method: 'PATCH', body: { status: $('#st-status', el).value, location: $('#st-loc', el).value, note: $('#st-note', el).value } });
          S.dirty = true; toast('Holat yangilandi', 'success'); repaint(r.order);
        } catch (err) { toast(err.message, 'error'); }
      });
    });
    $('#save-pay', el).addEventListener('click', (e) => withBusy(e.currentTarget, async () => {
      try { const r = await A(`/admin/orders/${o.id}/payment`, { method: 'PATCH', body: { payment_status: $('#pay-status', el).value } }); S.dirty = true; toast("To'lov holati saqlandi", 'success'); repaint(r.order); }
      catch (err) { toast(err.message, 'error'); }
    }));
    const cancel = $('#cancel', el);
    if (cancel) cancel.addEventListener('click', async () => {
      if (!(await confirmDialog('Buyurtmani bekor qilasizmi?', `${o.code} bekor qilinadi, ${fmt.int(o.total_kg)} kg mahsulot omborga qaytariladi.`, 'Ha, bekor qilish', true))) return;
      try { const r = await A(`/admin/orders/${o.id}/status`, { method: 'PATCH', body: { status: 'cancelled' } }); S.dirty = true; toast('Buyurtma bekor qilindi', 'success'); repaint(r.order); }
      catch (err) { toast(err.message, 'error'); }
    });
  }

  /* ============================================================ OMBOR */
  async function inventoryView() {
    mount(view, html`
      <div class="topbar"><div><h1>Ombor: kirdi-chiqdi</h1><p>Qoldiq, narxlar va barcha harakatlar jurnali</p></div>
        <div class="row wrap-row"><button class="btn btn-grape" id="add-stock">${icon('plus', 17)}Kirdi qo'shish</button><button class="btn btn-ghost" id="new-variety">${icon('grape', 17)}Yangi nav</button></div></div>
      <section class="panel" style="margin-bottom:18px"><div class="panel-head"><div><h3>Uzum navlari va qoldiq</h3><p>Buyurtma tushganda qoldiq avtomatik kamayadi</p></div></div><div id="inv-table"><div class="skeleton" style="height:240px"></div></div></section>
      <section class="panel"><div class="panel-head"><div><h3>Harakatlar jurnali</h3><p>Oxirgi 50 ta yozuv</p></div></div><div id="moves"><div class="skeleton" style="height:240px"></div></div></section>`);
    $('#add-stock').addEventListener('click', () => stockModal());
    $('#new-variety').addEventListener('click', () => varietyModal());
    await loadInventory();
  }

  let varieties = [];
  async function loadInventory() {
    const [v, mv] = await Promise.all([A('/admin/varieties'), A('/admin/inventory/movements?limit=50')]);
    varieties = v.items;
    const label = { ok: 'Yetarli', low: 'Kam', out: 'Tugagan' };
    mount($('#inv-table'), html`<div class="table-scroll"><table class="table">
      <thead><tr><th>Nav</th><th class="right">Qoldiq</th><th>Holat</th><th class="right">Minimal</th><th class="right">Sotuv $/kg</th><th class="right">Xarid $/kg</th><th class="right">Marja</th><th class="right">Qiymati</th><th></th></tr></thead>
      <tbody>${varieties.map((x) => html`<tr style="${x.is_active ? '' : 'opacity:.55'}">
        <td><span class="cell-var"><i class="dot" style="background:${x.color_hex}"></i>${x.name}</span><span class="sub">${x.region}${x.is_active ? '' : ' · sotuvda emas'}</span></td>
        <td class="right num"><b>${fmt.int(x.stock_kg)} kg</b></td>
        <td><span class="badge badge-${x.stock_status}">${label[x.stock_status]}</span></td>
        <td class="right num">${fmt.int(x.min_stock_kg)}</td><td class="right num">${fmt.usd2(x.price_usd)}</td><td class="right num">${fmt.usd2(x.cost_usd)}</td>
        <td class="right num">${fmt.num(x.margin_pct)}%</td><td class="right num">${fmt.usd(x.stock_value_usd, 0)}</td>
        <td class="right"><button class="btn btn-ghost btn-sm" data-add="${x.id}" aria-label="${x.name}: kirdi qo'shish">${icon('plus', 14)}</button>
          <button class="btn btn-ghost btn-sm" data-edit="${x.id}" aria-label="${x.name}: tahrirlash">${icon('edit', 14)}</button></td></tr>`)}</tbody></table></div>`);
    mount($('#moves'), mv.items.length ? html`<div class="table-scroll"><table class="table">
      <thead><tr><th>Sana</th><th>Nav</th><th>Tur</th><th>Yo'nalish</th><th class="right">Miqdor</th><th class="right">Narx $/kg</th><th>Izoh</th></tr></thead>
      <tbody>${mv.items.map((x) => html`<tr><td>${fmt.dateTime(x.at)}</td><td><b>${x.variety_name}</b></td><td>${KIND_LABEL[x.kind] || x.kind}</td>
        <td><span class="${x.direction === 'in' ? 'dir-in' : 'dir-out'}">${x.direction === 'in' ? '↓ Kirdi' : '↑ Chiqdi'}</span></td>
        <td class="right num ${x.direction === 'in' ? 'dir-in' : 'dir-out'}">${x.kg > 0 ? '+' : ''}${fmt.num(x.kg)} kg</td><td class="right num">${x.unit_cost ? fmt.usd2(x.unit_cost) : '—'}</td>
        <td>${x.order_code || x.note || ''}</td></tr>`)}</tbody></table></div>` : html`<div class="empty">Harakatlar yo'q</div>`);
  }
  view.addEventListener('click', (e) => {
    const add = e.target.closest('[data-add]'), edit = e.target.closest('[data-edit]');
    if (add) stockModal(Number(add.dataset.add));
    if (edit) varietyModal(varieties.find((v) => v.id === Number(edit.dataset.edit)));
  });

  function stockModal(selectedId) {
    const m = modal(html`
      <div class="modal-head"><h3>Kirdi / chiqdi qo'shish</h3><button class="btn btn-ghost btn-icon btn-sm" data-close aria-label="Yopish">${icon('x', 18)}</button></div>
      <form class="stack" id="stock-form" novalidate>
        <div class="field"><label for="s-var">Uzum navi</label><select class="select" id="s-var">${varieties.map((v) => html`<option value="${v.id}" ${v.id === selectedId ? 'selected' : ''}>${v.name} (qoldiq ${fmt.int(v.stock_kg)} kg)</option>`)}</select></div>
        <div class="field"><label for="s-kind">Harakat turi</label><select class="select" id="s-kind">
          <option value="harvest">Fermerlardan xarid (kirdi)</option><option value="import">Import (kirdi)</option>
          <option value="waste">Brak / yo'qotish (chiqdi)</option><option value="adjust">Tuzatish (+ yoki −)</option></select></div>
        <div class="form-grid"><div class="field"><label for="s-kg">Miqdor, kg</label><input class="input" id="s-kg" type="number" step="0.1" inputmode="decimal"></div>
          <div class="field"><label for="s-cost">Narx, $/kg <span class="muted">(ixtiyoriy)</span></label><input class="input" id="s-cost" type="number" step="0.01" min="0" inputmode="decimal"></div></div>
        <div class="field"><label for="s-note">Izoh</label><input class="input" id="s-note" maxlength="200" placeholder="Masalan: Samarqand fermerlari, 3-partiya"></div>
        <div class="form-error" id="s-err" hidden role="alert"></div>
        <div class="row" style="justify-content:flex-end"><button type="button" class="btn btn-ghost" data-close>Bekor qilish</button><button class="btn btn-primary" type="submit">Saqlash</button></div>
      </form>`);
    $('#stock-form', m.el).addEventListener('submit', async (e) => {
      e.preventDefault();
      const err = $('#s-err', m.el); err.hidden = true;
      await withBusy($('button[type=submit]', m.el), async () => {
        try {
          const kg = $('#s-kg', m.el).value, cost = $('#s-cost', m.el).value;
          const r = await A('/admin/inventory', { method: 'POST', body: { variety_id: Number($('#s-var', m.el).value), kind: $('#s-kind', m.el).value, kg: kg === '' ? null : Number(kg), unit_cost: cost === '' ? 0 : Number(cost), note: $('#s-note', m.el).value } });
          toast(`Saqlandi. Yangi qoldiq: ${fmt.int(r.new_stock_kg)} kg`, 'success');
          m.close(); await loadCoreSilent(); if (location.hash === '#inventory') await loadInventory(); else route();
        } catch (ex) { err.hidden = false; err.textContent = ex.message; }
      });
    });
  }
  async function loadCoreSilent() { try { await loadCore(S.year); renderSidebar(location.hash || '#overview'); } catch { /* ignore */ } }

  function varietyModal(v) {
    const isNew = !v;
    v = v || { name: '', name_en: '', region: '', description: '', taste: '', season: '', color_hex: '#7b4a8a', shape: 'oval', brix: 19, seedless: false, price_usd: '', cost_usd: '', min_stock_kg: 1000, is_active: true };
    const m = modal(html`
      <div class="modal-head"><h3>${isNew ? "Yangi uzum navi" : `${v.name}: tahrirlash`}</h3><button class="btn btn-ghost btn-icon btn-sm" data-close aria-label="Yopish">${icon('x', 18)}</button></div>
      <form id="var-form" novalidate><div class="form-grid">
        <div class="field"><label for="v-name">Nomi</label><input class="input" id="v-name" value="${v.name}" maxlength="60"></div>
        <div class="field"><label for="v-en">Inglizcha nomi (invoys uchun)</label><input class="input" id="v-en" value="${v.name_en}" maxlength="60"></div>
        <div class="field"><label for="v-region">Hudud</label><input class="input" id="v-region" value="${v.region}" maxlength="60"></div>
        <div class="field"><label for="v-season">Mavsum</label><input class="input" id="v-season" value="${v.season}" placeholder="Avg – Okt" maxlength="40"></div>
        <div class="field"><label for="v-price">Sotuv narxi, $/kg</label><input class="input" id="v-price" type="number" step="0.01" min="0.05" value="${v.price_usd}"></div>
        <div class="field"><label for="v-cost">Xarid narxi, $/kg</label><input class="input" id="v-cost" type="number" step="0.01" min="0" value="${v.cost_usd}"></div>
        <div class="field"><label for="v-min">Minimal qoldiq, kg</label><input class="input" id="v-min" type="number" min="0" value="${v.min_stock_kg}"></div>
        <div class="field"><label for="v-brix">Shakar (Brix)</label><input class="input" id="v-brix" type="number" step="0.5" min="5" max="35" value="${v.brix}"></div>
        ${isNew ? html`<div class="field"><label for="v-stock">Boshlang'ich qoldiq, kg</label><input class="input" id="v-stock" type="number" min="0" value="0"></div>` : ''}
        <div class="field"><label for="v-shape">Shingil shakli</label><select class="select" id="v-shape">${[['round', 'Yumaloq'], ['oval', 'Oval'], ['long', 'Uzun']].map(([k, l]) => html`<option value="${k}" ${k === v.shape ? 'selected' : ''}>${l}</option>`)}</select></div>
        <div class="field"><label for="v-color">Rangi (rasm uchun)</label><input class="input" id="v-color" type="color" value="${v.color_hex}" style="padding:4px;min-height:44px"></div>
        <div class="field"><label for="v-taste">Ta'mi</label><input class="input" id="v-taste" value="${v.taste}" maxlength="100"></div>
        <div class="field span-2"><label for="v-desc">Tavsif</label><textarea class="textarea" id="v-desc" maxlength="400">${v.description}</textarea></div>
        <label class="check-pill"><input type="checkbox" id="v-seedless" ${v.seedless ? 'checked' : ''}> Urug'siz</label>
        ${isNew ? '' : html`<label class="check-pill"><input type="checkbox" id="v-active" ${v.is_active ? 'checked' : ''}> Katalogda ko'rinsin</label>`}
      </div>
      <div class="form-error" id="v-err" hidden role="alert" style="margin-top:14px"></div>
      <div class="row" style="justify-content:flex-end;margin-top:18px"><button type="button" class="btn btn-ghost" data-close>Bekor qilish</button><button class="btn btn-primary" type="submit">Saqlash</button></div></form>`, { wide: true });
    $('#var-form', m.el).addEventListener('submit', async (e) => {
      e.preventDefault();
      const err = $('#v-err', m.el); err.hidden = true;
      const num = (id) => { const x = $(id, m.el).value; return x === '' ? null : Number(x); };
      const body = {
        name: $('#v-name', m.el).value, name_en: $('#v-en', m.el).value, region: $('#v-region', m.el).value, season: $('#v-season', m.el).value,
        price_usd: num('#v-price'), cost_usd: num('#v-cost') ?? 0, min_stock_kg: num('#v-min') ?? 0, brix: num('#v-brix') ?? 18,
        shape: $('#v-shape', m.el).value, color_hex: $('#v-color', m.el).value, taste: $('#v-taste', m.el).value, description: $('#v-desc', m.el).value,
        seedless: $('#v-seedless', m.el).checked,
      };
      if (isNew) body.stock_kg = num('#v-stock') ?? 0; else body.is_active = $('#v-active', m.el).checked;
      await withBusy($('button[type=submit]', m.el), async () => {
        try {
          await A(isNew ? '/admin/varieties' : `/admin/varieties/${v.id}`, { method: isNew ? 'POST' : 'PATCH', body });
          toast(isNew ? "Yangi nav qo'shildi" : 'Saqlandi', 'success'); m.close(); await loadCoreSilent(); await loadInventory();
        } catch (ex) { err.hidden = false; err.textContent = ex.message; }
      });
    });
  }

  /* ============================================================ HISOBOTLAR */
  function reportsView() {
    const an = S.an, m = an.monthly, d = an.demand;
    const sum = (key) => m.reduce((a, x) => a + x[key], 0);
    mount(view, html`
      <div class="topbar"><div><h1>Hisobotlar va talab</h1><p>Oylik va yillik oldi-sotdi, kirdi-chiqdi, uzumga talab darajasi</p></div>
        <div class="row wrap-row">${yearSelect('rp-year', an.years, S.year)}<button class="btn btn-ghost btn-sm" id="csv">${icon('download', 16)}CSV</button><button class="btn btn-primary btn-sm" onclick="window.print()">${icon('print', 16)}Chop etish</button></div></div>

      <section class="panel" style="margin-bottom:18px"><div class="panel-head"><div><h3>Oylik hisobot, ${S.year}</h3><p>Eksport (sotuv) va kirdi (fermerlardan xarid, import)</p></div></div>
        <div class="table-scroll"><table class="table"><thead><tr><th>Oy</th><th class="right">Buyurtma</th><th class="right">Tushum</th><th class="right">Eksport, kg</th><th class="right">Xarid, kg</th><th class="right">Import, kg</th><th class="right">Kirim xarajati</th><th class="right">Tovar foydasi</th></tr></thead>
          <tbody>${m.map((x) => html`<tr><td><b>${x.label}</b></td><td class="right num">${fmt.int(x.orders)}</td><td class="right num">${fmt.usd(x.revenue, 0)}</td><td class="right num">${fmt.int(x.export_kg)}</td><td class="right num">${fmt.int(x.harvest_kg)}</td><td class="right num">${fmt.int(x.import_kg)}</td><td class="right num">${fmt.usd(x.inbound_cost, 0)}</td><td class="right num">${fmt.usd(x.goods_margin, 0)}</td></tr>`)}</tbody>
          <tfoot><tr><td>Jami</td><td class="right num">${fmt.int(sum('orders'))}</td><td class="right num">${fmt.usd(sum('revenue'), 0)}</td><td class="right num">${fmt.int(sum('export_kg'))}</td><td class="right num">${fmt.int(sum('harvest_kg'))}</td><td class="right num">${fmt.int(sum('import_kg'))}</td><td class="right num">${fmt.usd(sum('inbound_cost'), 0)}</td><td class="right num">${fmt.usd(sum('goods_margin'), 0)}</td></tr></tfoot></table></div></section>

      <div class="grid-2">
        <section class="panel" id="p-rev2"><div class="panel-head"><div><h3>Oylik tushum</h3><p>$ · ${S.year}-yil</p></div>${tabsHtml}</div><div class="chart-host"></div></section>
        <section class="panel" id="p-flow2"><div class="panel-head"><div><h3>Kirdi va chiqdi</h3><p>kg · ${S.year}-yil</p></div>${tabsHtml}</div><div class="chart-host"></div></section>
      </div>

      <section class="panel" style="margin-bottom:18px"><div class="panel-head"><div><h3>Yillik hisobot</h3><p>Barcha yillar bo'yicha</p></div></div>
        <div class="table-scroll"><table class="table"><thead><tr><th>Yil</th><th class="right">Buyurtma</th><th class="right">Tushum</th><th class="right">To'langan</th><th class="right">Eksport, kg</th><th class="right">Kirdi, kg</th><th class="right">Import, kg</th><th class="right">Tovar foydasi</th></tr></thead>
          <tbody>${an.yearly.map((y) => html`<tr><td><b>${y.year}</b></td><td class="right num">${fmt.int(y.orders)}</td><td class="right num">${fmt.usd(y.revenue, 0)}</td><td class="right num">${fmt.usd(y.paid, 0)}</td><td class="right num">${fmt.int(y.export_kg)}</td><td class="right num">${fmt.int(y.inbound_kg)}</td><td class="right num">${fmt.int(y.import_kg)}</td><td class="right num">${fmt.usd(y.goods_margin, 0)}</td></tr>`)}</tbody></table></div></section>

      <section class="panel" style="margin-bottom:18px"><div class="panel-head"><div><h3>Uzumga talab darajasi</h3><p>So'nggi 30 kun, eng ko'p buyurtma qilingan navga nisbatan. Jami ${fmt.int(d.total_kg_30)} kg ${delta(d.trend_pct)} avvalgi 30 kunga nisbatan</p></div></div>
        <div class="demand-row head"><span>Nav</span><span class="right">30 kun, kg</span><span>Talab</span><span class="right">O'zgarish</span><span class="right">Qoldiq</span></div>
        ${d.varieties.map((v) => html`<div class="demand-row">
          <span class="cell-var"><i class="dot" style="background:${v.color_hex}"></i>${v.name}</span>
          <span class="right num">${fmt.int(v.kg_30)}</span>
          <span><div class="meter" role="img" aria-label="Talab ${v.score}%"><i style="width:${Math.max(3, v.score)}%"></i></div></span>
          <span class="right">${v.trend_pct === null ? html`<span class="muted">—</span>` : html`<span class="${v.trend_pct >= 0 ? 'trend-up' : 'trend-down'}">${fmt.pct(v.trend_pct)}</span>`}</span>
          <span class="right num">${fmt.int(v.stock_kg)} kg<span class="sub" style="display:block;font-size:.75rem;color:var(--muted)">${v.days_of_cover !== null ? `~${v.days_of_cover} kun` : '—'}</span></span>
          <span style="grid-column:1/-1;margin-top:-6px">${levelBadge(v)} <span class="hint">· yil davomida ${fmt.int(v.kg_year)} kg, ${v.orders_year} buyurtma, ${fmt.usd(v.revenue_year, 0)}</span></span>
        </div>`)}</section>

      <div class="grid-2">
        <section class="panel"><div class="panel-head"><div><h3>Davlatlar bo'yicha tushum</h3><p>Qaysi bozorga ko'p sotilmoqda</p></div></div><div id="by-country"></div></section>
        <section class="panel"><div class="panel-head"><div><h3>Transport turi</h3><p>Buyurtmalar bo'yicha, kg</p></div></div><div id="by-mode"></div></section>
      </div>`);

    $('#rp-year').addEventListener('change', async (e) => { S.year = Number(e.target.value); await route(); });
    $('#csv').addEventListener('click', (e) => withBusy(e.currentTarget, async () => {
      try {
        const res = await A('/admin/export/orders.csv', { raw: true });
        const url = URL.createObjectURL(await res.blob());
        const a = Object.assign(document.createElement('a'), { href: url, download: 'buyurtmalar.csv' });
        document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
      } catch (err) { toast(err.message, 'error'); }
    }));
    togglePanel($('#p-rev2'),
      (h) => { Charts.columns(h, { labels: m.map((x) => x.label), series: [{ name: 'Tushum', color: Charts.COLORS.out, values: m.map((x) => x.revenue) }], fmtValue: (v) => fmt.usd(v, 0), height: 260, labelMax: true, ariaLabel: 'Oylik tushum' }); Charts.watch(h); },
      (h) => Charts.table(h, { head: ['Oy', 'Tushum'], rows: m.map((x) => [x.label, fmt.usd(x.revenue, 0)]) }));
    togglePanel($('#p-flow2'),
      (h) => { Charts.columns(h, { labels: m.map((x) => x.label), series: [{ name: 'Chiqdi (eksport)', color: Charts.COLORS.out, values: m.map((x) => x.export_kg) }, { name: 'Kirdi (xarid + import)', color: Charts.COLORS.in, values: m.map((x) => x.inbound_kg) }], fmtValue: fmt.kg, height: 260, ariaLabel: 'Kirdi va chiqdi' }); Charts.watch(h); },
      (h) => Charts.table(h, { head: ['Oy', 'Chiqdi, kg', 'Kirdi, kg'], rows: m.map((x) => [x.label, fmt.int(x.export_kg), fmt.int(x.inbound_kg)]) }));
    Charts.hbars($('#by-country'), { rows: an.countries.map((c) => ({ label: c.name, value: c.revenue, display: fmt.usd(c.revenue, 0), sub: `${c.share_pct}%` })) });
    const modeName = { truck: 'Sovutgichli fura (avto)', air: 'Aviayuk' };
    Charts.segmented($('#by-mode'), an.modes.map((x, i) => ({ label: modeName[x.mode] || x.mode, value: x.kg, color: i === 0 ? Charts.COLORS.out : '#e08a1e' })), (v) => `${fmt.int(v)} kg`);
  }

  /* ============================================================ MIJOZLAR */
  async function customersView() {
    mount(view, html`<div class="topbar"><div><h1>Mijozlar</h1><p>Ro'yxatdan o'tgan xaridorlar va ularning buyurtmalari</p></div></div>
      <section class="panel"><div id="cust"><div class="skeleton" style="height:240px"></div></div></section>`);
    try {
      const list = (await A('/admin/customers')).items;
      mount($('#cust'), list.length ? html`<div class="table-scroll"><table class="table"><thead><tr><th>Mijoz</th><th>Davlat</th><th>Aloqa</th><th class="right">Buyurtma</th><th class="right">Jami</th><th class="right">Hajm</th><th>Oxirgi buyurtma</th></tr></thead>
        <tbody>${list.map((c) => html`<tr><td><b>${c.company || c.name}</b><span class="sub">${c.name}</span></td><td>${c.country}</td><td>${c.email}<span class="sub">${c.phone}</span></td>
          <td class="right num">${fmt.int(c.orders)}</td><td class="right num"><b>${fmt.usd(c.spent, 0)}</b></td><td class="right num">${fmt.int(c.kg)} kg</td><td>${c.last_order ? fmt.date(c.last_order.replace(' ', 'T') + 'Z') : '—'}</td></tr>`)}</tbody></table></div>`
        : html`<div class="empty"><strong>Hali mijoz yo'q</strong>Mijozlar ro'yxatdan o'tgach shu yerda ko'rinadi.</div>`);
    } catch (e) { toast(e.message, 'error'); }
  }

  route();
})();
