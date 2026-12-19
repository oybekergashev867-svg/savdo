/* UzGrape — Commercial Invoice va Packing List: ma'lumotni API'dan olib, A4 ko'rinishida chiqaradi */
(function () {
  'use strict';
  const { html, raw, mount, $, $$, api, fmt, session, brandMark } = UG;

  const params = new URLSearchParams(location.search);
  const orderId = Number(params.get('order'));
  let type = params.get('type') === 'packing-list' ? 'packing-list' : 'invoice';
  const host = $('#sheet-host');

  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const dateEn = (iso) => { const [y, m, d] = iso.split('-').map(Number); return `${d} ${MON[m - 1]} ${y}`; };
  const money = (n) => (n < 0 ? '−' : '') + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const qty = (n) => Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 });

  $('#back').addEventListener('click', (e) => {
    if (window.opener || history.length > 1) { e.preventDefault(); if (window.opener) window.close(); else history.back(); }
  });
  $('#print').addEventListener('click', () => window.print());
  $$('.doc-toolbar [data-type]').forEach((b) => b.addEventListener('click', () => { type = b.dataset.type; history.replaceState(null, '', `?order=${orderId}&type=${type}`); load(); }));

  function message(title, text, link) {
    mount(host, html`<div class="sheet"><div class="d-state"><h1 style="font-size:18pt">${title}</h1><p style="margin:10px 0 18px;color:#55555e">${text}</p>${link || ''}</div></div>`);
  }

  async function fetchDoc() {
    // Avval admin, so'ng mijoz sessiyasi bilan urinib ko'ramiz
    const roles = ['admin', 'customer'].filter((r) => session(r).get()?.token);
    if (!roles.length) return { auth: false };
    let lastErr;
    for (const role of roles) {
      try { return { doc: await api(`/orders/${orderId}/documents/${type}`, { role, redirect: false }) }; }
      catch (e) { lastErr = e; if (e.status !== 401 && e.status !== 404) break; }
    }
    return { error: lastErr };
  }

  function partyBox(title, lines) {
    return html`<div class="d-box"><h4>${title}</h4><p>${lines.filter(Boolean).map((l, i) => html`${i ? raw('<br>') : ''}${i === 0 ? html`<b>${l}</b>` : l}`)}</p></div>`;
  }

  function header(d) {
    const c = d.company;
    return html`
      <div class="d-head">
        <div class="d-company"><span id="logo">${brandMark()}</span>
          <div><b>${c.name}</b><span>${c.address}</span><span>${c.phone} · ${c.email}</span>${c.tin ? html`<span>TIN: ${c.tin}</span>` : ''}</div></div>
        <div class="d-title"><h1>${d.title}</h1>
          <div class="num">No. <b>${d.number}</b></div><div class="num">Date: <b>${dateEn(d.date)}</b></div><div class="num">Order ref.: <b>${d.reference}</b></div></div>
      </div>
      <div class="d-parties">
        ${partyBox('EXPORTER / SHIPPER', [c.name, c.address, c.tin ? `TIN: ${c.tin}` : '', `${c.phone} · ${c.email}`])}
        ${partyBox('CONSIGNEE / SHIP TO', [d.consignee.company, d.consignee.address, `${d.consignee.city}, ${d.consignee.country}`, `Attn: ${d.consignee.contact} · ${d.consignee.phone}`, d.consignee.email])}
      </div>`;
  }

  function invoice(d) {
    const bank = d.company.bank || d.company.swift || d.company.account;
    return html`<div class="sheet">
      ${header(d)}
      <div class="d-meta">
        <div><small>Incoterms 2020</small><b>${d.incoterm}</b></div>
        <div><small>Route</small><b>${d.route}</b></div>
        <div><small>Transport</small><b>${d.transport}</b></div>
        <div><small>Payment terms</small><b>${d.payment_terms}</b></div>
        <div><small>Country of origin</small><b>Uzbekistan</b></div>
        <div><small>Currency</small><b>${d.currency}</b></div>
      </div>
      <div class="d-table-wrap"><table class="d-table">
        <thead><tr><th>#</th><th>Description of goods</th><th>HS code</th><th>Packing</th><th class="r">Net, kg</th><th class="r">Unit price, USD/kg</th><th class="r">Amount, USD</th></tr></thead>
        <tbody>${d.items.map((i) => html`<tr><td>${i.no}</td><td>${i.description}<br><small style="color:#6b6b75">Origin: ${i.origin}</small></td><td>${i.hs_code}</td><td>${i.packing}</td><td class="r">${qty(i.net_kg)}</td><td class="r">${money(i.unit_price)}</td><td class="r">${money(i.amount)}</td></tr>`)}</tbody>
        <tfoot><tr><td colspan="4">Total goods</td><td class="r">${qty(d.totals.net_kg)}</td><td></td><td class="r">${money(d.items.reduce((a, i) => a + i.amount, 0))}</td></tr></tfoot>
      </table></div>
      <div class="d-sum">
        ${d.charges.map((c) => html`<div><span>${c.label}</span><span>${money(c.amount)}</span></div>`)}
        <div class="total"><span>TOTAL (USD)</span><span>${money(d.total)}</span></div>
      </div>
      <p class="d-words"><b>Amount in words:</b> ${d.total_words}.</p>
      <p class="d-words" style="color:#3d3d46;font-size:8.5pt">Total packages: ${qty(d.totals.boxes)} · Net weight: ${qty(d.totals.net_kg)} kg · Gross weight: ${qty(d.totals.gross_kg)} kg</p>
      <p class="d-notes">${d.declaration}</p>
      ${bank ? html`<div class="d-bank"><b>Bank details:</b> ${[d.company.bank, d.company.swift && `SWIFT: ${d.company.swift}`, d.company.account && `Account: ${d.company.account}`].filter(Boolean).join(' · ')}</div>` : ''}
      <div class="d-sign"><div>Authorized signature and stamp<small>${d.company.name}</small></div><div>Date and place<small>${dateEn(d.date)}, Tashkent</small></div></div>
      <p class="d-foot">Generated by UzGrape · ${d.number} · ${d.reference}</p>
    </div>`;
  }

  function packing(d) {
    return html`<div class="sheet">
      ${header(d)}
      <div class="d-meta">
        <div><small>Related invoice</small><b>${d.invoice_number}</b></div>
        <div><small>Route</small><b>${d.route}</b></div>
        <div><small>Transport</small><b>${d.transport}</b></div>
        <div><small>Shipping marks</small><b>${d.shipping_marks}</b></div>
        <div><small>Carriage temperature</small><b>${d.temperature}</b></div>
        <div><small>Country of origin / HS code</small><b>${d.origin} · ${d.hs_code}</b></div>
      </div>
      <div class="d-table-wrap"><table class="d-table">
        <thead><tr><th>#</th><th>Description of goods</th><th>Packing</th><th class="r">Packages</th><th class="r">Net, kg</th><th class="r">Tare, kg</th><th class="r">Gross, kg</th><th class="r">Vol., m³</th></tr></thead>
        <tbody>${d.items.map((i) => html`<tr><td>${i.no}</td><td>${i.description}</td><td>${i.packing}<br><small style="color:#6b6b75">${i.material}</small></td><td class="r">${qty(i.boxes)}</td><td class="r">${qty(i.net_kg)}</td><td class="r">${qty(i.tare_kg)}</td><td class="r">${qty(i.gross_kg)}</td><td class="r">${qty(i.volume_m3)}</td></tr>`)}</tbody>
        <tfoot><tr><td colspan="3">Total</td><td class="r">${qty(d.totals.boxes)}</td><td class="r">${qty(d.totals.net_kg)}</td><td class="r">${qty(d.totals.gross_kg - d.totals.net_kg)}</td><td class="r">${qty(d.totals.gross_kg)}</td><td class="r">${qty(d.totals.volume_m3)}</td></tr></tfoot>
      </table></div>
      <div class="d-sum" style="width:48%">
        <div><span>Total packages</span><span>${qty(d.totals.boxes)}</span></div>
        <div><span>Pallets (approx.)</span><span>${qty(d.totals.pallets)}</span></div>
        <div><span>Net weight</span><span>${qty(d.totals.net_kg)} kg</span></div>
        <div class="total"><span>Gross weight</span><span>${qty(d.totals.gross_kg)} kg</span></div>
      </div>
      <ul class="d-notes">${d.notes.map((n) => html`<li>${n}</li>`)}</ul>
      <div class="d-sign"><div>Packed and released by<small>${d.company.name}</small></div><div>Received by (consignee)<small>Name, signature, date</small></div></div>
      <p class="d-foot">Generated by UzGrape · ${d.number} · ${d.reference}</p>
    </div>`;
  }

  async function load() {
    $$('.doc-toolbar [data-type]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.type === type)));
    if (!orderId) { message('Buyurtma ko\'rsatilmagan', 'Hujjatni buyurtma sahifasidagi tugma orqali oching.', html`<a class="btn btn-primary" href="/">Bosh sahifa</a>`); return; }
    mount(host, html`<div class="sheet"><div class="skeleton" style="height:420px"></div></div>`);
    const r = await fetchDoc();
    if (r.auth === false) { message('Kirish talab qilinadi', 'Hujjatlarni ko\'rish uchun hisobingizga kiring.', html`<a class="btn btn-primary" href="/login.html?next=${encodeURIComponent(location.pathname + location.search)}">Mijoz paneliga kirish</a>`); return; }
    if (r.error) { message('Hujjatni ochib bo\'lmadi', r.error.message, html`<a class="btn btn-primary" href="/">Bosh sahifa</a>`); return; }
    document.title = `${r.doc.number} — ${r.doc.title}`;
    mount(host, type === 'invoice' ? invoice(r.doc) : packing(r.doc));
    const logo = $('#logo svg'); if (logo) logo.style.cssText = 'width:34px;height:34px';
  }

  load();
})();
