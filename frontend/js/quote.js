/* Narx va yetkazib berish vaqti hisoblagichi (bosh sahifada ham, buyurtma formasida ham ishlatiladi).
   Server /api/quote orqali hisoblaydi — narx hech qachon brauzerda "taxmin" qilinmaydi. */
import { api, debounce, esc, errorMessage, fmtKg, fmtMoney, fmtPrice, fmtRange, fmtNum, icon, modeIcon } from './common.js';
import { grapeSVG } from './grape-art.js';

const MAX_BOXES = 5000;

export class QuoteBuilder {
  /**
   * @param {HTMLElement} host
   * @param {{meta:object, varieties:object[], onChange?:(q:object|null)=>void, onVarietyColor?:(v:object)=>void,
   *          defaults?:{boxes?:number, country_code?:string, mode?:string, variety_id?:number}}} opts
   */
  constructor(host, { meta, varieties, onChange, onVarietyColor, defaults = {} }) {
    this.host = host;
    this.meta = meta;
    this.varieties = varieties;
    this.onChange = onChange || (() => {});
    this.onVarietyColor = onVarietyColor || (() => {});
    const firstInStock = varieties.find((v) => v.stock_kg > 0) || varieties[0];
    this.lines = [{
      variety_id: defaults.variety_id || (firstInStock && firstInStock.id),
      pack_type: 'box10',
      boxes: defaults.boxes || 120,
    }];
    this.country_code = defaults.country_code || 'RU';
    this.mode = defaults.mode || 'truck';
    this.quote = null;
    this.error = '';
    this.seq = 0;
    this.requestQuote = debounce(() => this.fetchQuote(), 220);
    this.render();
    this.normalizeMode();
    this.fetchQuote();
  }

  get country() { return this.meta.countries.find((c) => c.code === this.country_code); }
  variety(id) { return this.varieties.find((v) => v.id === Number(id)); }

  getPayload() {
    return {
      items: this.lines.map((l) => ({ variety_id: Number(l.variety_id), pack_type: l.pack_type, boxes: Number(l.boxes) })),
      country_code: this.country_code,
      mode: this.mode,
    };
  }

  /** Katalogdan nav tanlanganda chaqiriladi */
  selectVariety(id, { replace = true } = {}) {
    const existing = this.lines.find((l) => l.variety_id === Number(id));
    if (existing) { /* allaqachon bor */ } else if (replace && this.lines.length === 1) {
      this.lines[0].variety_id = Number(id);
    } else {
      this.lines.push({ variety_id: Number(id), pack_type: 'box10', boxes: 50 });
    }
    this.render();
    this.touchColor();
    this.fetchQuote();
  }

  touchColor() {
    const v = this.variety(this.lines[0].variety_id);
    if (v) this.onVarietyColor(v);
  }

  normalizeMode() {
    const c = this.country;
    if (!c) return;
    if (this.mode === 'truck' && !c.truck_ok) this.mode = 'air';
    if (this.mode === 'air' && !c.air_ok) this.mode = 'truck';
    this.renderDestination();
  }

  /* ---------- chizish ---------- */
  render() {
    this.host.innerHTML = `
      <div class="qb">
        <div class="qb-lines" data-lines></div>
        <button type="button" class="link-btn" data-add>${icon('plus', 16)} Yana nav qo'shish</button>
        <div class="qb-dest" data-dest></div>
        <div class="qb-result" data-result aria-live="polite"></div>
      </div>`;
    this.renderLines();
    this.renderDestination();
    this.renderResult();
    this.host.querySelector('[data-add]').addEventListener('click', () => {
      if (this.lines.length >= 12) return;
      const used = new Set(this.lines.map((l) => l.variety_id));
      const next = this.varieties.find((v) => !used.has(v.id) && v.stock_kg > 0) || this.varieties[0];
      this.lines.push({ variety_id: next.id, pack_type: 'box10', boxes: 50 });
      this.renderLines();
      this.requestQuote();
    });
  }

  renderLines() {
    const wrap = this.host.querySelector('[data-lines]');
    wrap.innerHTML = this.lines.map((l, i) => this.lineHTML(l, i)).join('');
    wrap.querySelectorAll('.qb-line').forEach((row) => {
      const i = +row.dataset.i;
      const line = this.lines[i];
      row.querySelector('select').addEventListener('change', (e) => {
        line.variety_id = Number(e.target.value);
        this.patchLine(i);
        if (i === 0) this.touchColor();
        this.requestQuote();
      });
      row.querySelectorAll('[data-pack]').forEach((b) => b.addEventListener('click', () => {
        line.pack_type = b.dataset.pack;
        row.querySelectorAll('[data-pack]').forEach((x) => x.setAttribute('aria-checked', String(x === b)));
        this.patchLine(i);
        this.requestQuote();
      }));
      const input = row.querySelector('input');
      const setBoxes = (n) => {
        line.boxes = Math.max(1, Math.min(MAX_BOXES, Math.round(Number(n) || 1)));
        this.patchLine(i);
        this.requestQuote();
      };
      input.addEventListener('input', () => { if (input.value !== '') setBoxes(input.value); });
      input.addEventListener('blur', () => { input.value = line.boxes; });
      row.querySelector('[data-dec]').addEventListener('click', () => { setBoxes(line.boxes - 10); input.value = line.boxes; });
      row.querySelector('[data-inc]').addEventListener('click', () => { setBoxes(line.boxes + 10); input.value = line.boxes; });
      const rm = row.querySelector('[data-remove]');
      if (rm) rm.addEventListener('click', () => { this.lines.splice(i, 1); this.renderLines(); if (i === 0) this.touchColor(); this.requestQuote(); });
    });
  }

  lineHTML(l, i) {
    const v = this.variety(l.variety_id);
    const options = this.varieties.map((x) =>
      `<option value="${x.id}" ${x.id === Number(l.variety_id) ? 'selected' : ''} ${x.stock_kg <= 0 ? 'disabled' : ''}>${esc(x.name)} — ${fmtPrice(x.price_usd)}/kg${x.stock_kg <= 0 ? ' (tugagan)' : ''}</option>`).join('');
    const packs = this.meta.packs.map((p) =>
      `<button type="button" role="radio" aria-checked="${p.id === l.pack_type}" data-pack="${p.id}" title="${esc(p.label)}">${p.kg} kg</button>`).join('');
    return `
      <div class="qb-line" data-i="${i}">
        <span class="qb-swatch" data-swatch>${v ? grapeSVG({ color: v.color_hex, shape: v.shape, size: 30, seed: v.id }) : ''}</span>
        <div class="qb-line-main">
          <label class="sr-only" for="qb-v-${this.uid()}-${i}">Uzum navi</label>
          <select id="qb-v-${this.uid()}-${i}" class="select">${options}</select>
          <div class="qb-line-ctl">
            <div class="seg seg-sm" role="radiogroup" aria-label="Qadoqlash turi">${packs}</div>
            <div class="stepper">
              <button type="button" data-dec aria-label="10 quti kamaytirish">${icon('minus', 14)}</button>
              <input type="number" min="1" max="${MAX_BOXES}" step="1" inputmode="numeric" value="${l.boxes}" aria-label="Qutilar soni">
              <button type="button" data-inc aria-label="10 quti ko'paytirish">${icon('plus', 14)}</button>
            </div>
            <span class="qb-kg" data-kg></span>
          </div>
        </div>
        ${this.lines.length > 1 ? `<button type="button" class="icon-btn" data-remove aria-label="Qatorni o'chirish">${icon('x', 16)}</button>` : ''}
      </div>`;
  }

  uid() { return this._uid || (this._uid = Math.random().toString(36).slice(2, 7)); }

  patchLine(i) {
    const row = this.host.querySelector(`.qb-line[data-i="${i}"]`);
    if (!row) return;
    const l = this.lines[i];
    const v = this.variety(l.variety_id);
    const pack = this.meta.packs.find((p) => p.id === l.pack_type);
    const kg = l.boxes * pack.kg;
    row.querySelector('[data-kg]').textContent = `= ${fmtKg(kg)}${v ? ', ' + fmtMoney(kg * v.price_usd) : ''}`;
    if (v) row.querySelector('[data-swatch]').innerHTML = grapeSVG({ color: v.color_hex, shape: v.shape, size: 30, seed: v.id });
  }

  renderDestination() {
    const dest = this.host.querySelector('[data-dest]');
    if (!dest) return;
    const c = this.country;
    const countries = this.meta.countries.map((x) =>
      `<option value="${x.code}" ${x.code === this.country_code ? 'selected' : ''}>${esc(x.name)} — ${esc(x.hub)}</option>`).join('');
    const modes = this.meta.modes.map((m) => {
      const ok = c ? (m.id === 'truck' ? c.truck_ok : c.air_ok) : true;
      return `<button type="button" role="radio" aria-checked="${m.id === this.mode}" data-mode="${m.id}" ${ok ? '' : 'disabled'} title="${esc(ok ? m.note : 'Bu yo\'nalishda mavjud emas')}">${modeIcon(m.id, 16)}<span>${esc(m.label)}</span></button>`;
    }).join('');
    dest.innerHTML = `
      <div class="field"><label for="qb-country-${this.uid()}">Qayerga yetkaziladi</label>
        <select id="qb-country-${this.uid()}" class="select" data-country>${countries}</select></div>
      <div class="field"><span class="label">Yetkazish usuli</span>
        <div class="seg" role="radiogroup" aria-label="Yetkazish usuli">${modes}</div></div>`;
    dest.querySelector('[data-country]').addEventListener('change', (e) => {
      this.country_code = e.target.value;
      this.normalizeMode();
      this.requestQuote();
    });
    dest.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => {
      this.mode = b.dataset.mode;
      this.renderDestination();
      this.requestQuote();
    }));
    this.lines.forEach((_, i) => this.patchLine(i));
  }

  /* ---------- server bilan ---------- */
  async fetchQuote() {
    const seq = ++this.seq;
    this.loading = true;
    this.host.querySelector('[data-result]')?.classList.add('is-loading');
    try {
      const q = await api('/quote', { method: 'POST', body: this.getPayload() });
      if (seq !== this.seq) return;
      this.quote = q;
      this.error = '';
    } catch (e) {
      if (seq !== this.seq) return;
      this.quote = null;
      this.error = errorMessage(e);
    }
    this.loading = false;
    this.renderResult();
    this.lines.forEach((_, i) => this.patchLine(i));
    this.onChange(this.quote);
  }

  renderResult() {
    const box = this.host.querySelector('[data-result]');
    if (!box) return;
    box.classList.remove('is-loading');
    if (this.error) { box.innerHTML = `<p class="qb-error">${icon('alert', 18)}<span>${esc(this.error)}</span></p>`; return; }
    const q = this.quote;
    if (!q) { box.innerHTML = '<p class="muted">Hisob-kitob tayyorlanmoqda…</p>'; return; }
    const t = q.totals, e = q.eta;
    const segs = [
      ['Qadoqlash', e.prep_days, 's1'], ['Bojxona', e.export_days, 's2'],
      [q.mode === 'air' ? 'Parvoz' : "Yo'lda", e.transit_days, 's3'], ['Topshirish', e.clearance_days, 's4'],
    ];
    const total = segs.reduce((a, s) => a + s[1], 0);
    const bar = segs.map(([label, days, cls]) =>
      `<div class="seg-part ${cls}" style="flex:${days}"><i></i><span>${label}</span><b>${days} kun</b></div>`).join('');
    const rows = [
      [`Tovar (${fmtKg(t.net_kg)})`, fmtMoney(t.subtotal, true)],
      t.discount > 0 ? [`Ulgurji chegirma (${t.discount_pct}%)`, '−' + fmtMoney(t.discount, true)] : null,
      [`Qadoqlash (${fmtNum(t.boxes)} quti)`, fmtMoney(t.packaging, true)],
      [`${q.mode_label}, ${esc(q.country.hub)}gacha`, fmtMoney(t.freight, true)],
      ["Yuk sug'urtasi", fmtMoney(t.insurance, true)],
      ['Eksport hujjatlari va sertifikatlar', fmtMoney(t.docs_fee, true)],
    ].filter(Boolean).map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('');
    const warn = q.warnings.map((w) => `<li>${icon('alert', 16)}<span>${esc(w)}</span></li>`).join('');
    const tier = q.next_discount && q.next_discount.missing_kg > 0
      ? `<p class="qb-tip">Yana ${fmtKg(q.next_discount.missing_kg)} qo'shsangiz, ${q.next_discount.percent}% chegirma boshlanadi.</p>` : '';
    box.innerHTML = `
      <div class="qb-total">
        <div><span class="qb-total-label">Jami, ${esc(q.country.hub)}gacha yetkazilgan</span>
          <strong class="qb-total-num">${fmtMoney(t.total)}</strong>
          <span class="qb-per">≈ ${fmtPrice(t.price_per_kg_delivered)} har kilogramm uchun</span></div>
        <div class="qb-eta"><span class="qb-total-label">Taxminiy yetib borish</span>
          <strong>${fmtRange(e.date_from, e.date_to)}</strong>
          <span class="qb-per">${e.days_min}–${e.days_max} kun ichida</span></div>
      </div>
      <div class="qb-timeline" aria-label="Yetkazib berish bosqichlari, jami ${total} kun">${bar}</div>
      ${tier}
      ${warn ? `<ul class="qb-warn">${warn}</ul>` : ''}
      <details class="qb-details"><summary>Narx tarkibi${t.trucks ? `, ${t.trucks} ta fura, ${t.pallets} ta pallet` : `, ${t.pallets} ta pallet`}</summary>
        <div class="qb-rows">${rows}
          <div class="sum"><span>Jami</span><b>${fmtMoney(t.total, true)}</b></div></div>
        <p class="muted small">Narxlar AQSh dollarida, DAP shartlarida. Tariflar taxminiy; buyurtmadan keyin hujjatlar rasmiylashtiriladi.</p>
      </details>`;
  }
}
