/* UzGrape — yengil SVG/HTML grafiklar (tashqi kutubxonasiz). Ranglar dataviz tekshiruvidan o'tgan:
   eksport (chiqdi) #5b3a9a, kirdi #1f9d6b. */
(function () {
  'use strict';
  const { esc, fmt } = UG;
  const NS = 'http://www.w3.org/2000/svg';
  const COLORS = { out: '#5b3a9a', in: '#1f9d6b' };

  /* ---- yagona tooltip ---- */
  let tip;
  function tipEl() {
    if (!tip) { tip = document.createElement('div'); tip.className = 'chart-tip'; tip.setAttribute('role', 'tooltip'); document.body.appendChild(tip); }
    return tip;
  }
  function showTip(html, x, y) {
    const t = tipEl();
    t.innerHTML = html;
    t.style.display = 'block';
    const w = t.offsetWidth, h = t.offsetHeight;
    let left = x + 14, top = y - h - 10;
    if (left + w > window.innerWidth - 8) left = x - w - 14;
    if (top < 8) top = y + 16;
    t.style.left = `${Math.max(8, left)}px`;
    t.style.top = `${top}px`;
  }
  const hideTip = () => { if (tip) tip.style.display = 'none'; };

  function niceMax(v) {
    if (v <= 0) return 1;
    const p = Math.pow(10, Math.floor(Math.log10(v)));
    const n = v / p;
    const step = n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10;
    return step * p;
  }

  function el(name, attrs = {}, parent) {
    const e = document.createElementNS(NS, name);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    if (parent) parent.appendChild(e);
    return e;
  }

  function topRounded(x, y, w, h, r) {
    r = Math.min(r, w / 2, h);
    return `M${x},${y + h} V${y + r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${y + h} Z`;
  }

  /* ---------------------------------------------------------------- ustunli grafik */
  function columns(host, opts) {
    host.__chart = () => columns(host, opts);
    const { labels, series, fmtValue = fmt.int, fmtTick = fmt.compact, height = 260, ariaLabel = '', labelMax = false } = opts;
    host.innerHTML = '';
    host.classList.add('chart');

    if (series.length > 1) {
      const lg = document.createElement('div');
      lg.className = 'legend';
      lg.innerHTML = series.map((s) => `<span><i style="background:${s.color}"></i>${esc(s.name)}</span>`).join('');
      host.appendChild(lg);
    }

    const W = Math.max(280, host.clientWidth || 600), H = height;
    const m = { t: 22, r: 6, b: 28, l: 46 };
    const iw = W - m.l - m.r, ih = H - m.t - m.b;
    const maxV = niceMax(Math.max(0, ...series.flatMap((s) => s.values)));
    const y = (v) => m.t + ih - (v / maxV) * ih;

    const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: 'img', 'aria-label': ariaLabel });
    host.appendChild(svg);

    for (let i = 0; i <= 4; i++) {
      const v = (maxV / 4) * i, yy = y(v);
      el('line', { x1: m.l, x2: W - m.r, y1: yy, y2: yy, stroke: i === 0 ? '#c9c2d8' : '#ece9f2', 'stroke-width': 1 }, svg);
      const t = el('text', { x: m.l - 8, y: yy + 4, 'text-anchor': 'end', class: 'ax' }, svg);
      t.textContent = fmtTick(v);
    }

    const n = labels.length, gw = iw / n;
    const k = series.length, gap = 2;
    const bw = Math.min(24, (gw * 0.72 - gap * (k - 1)) / k);
    const groupW = bw * k + gap * (k - 1);

    const hover = el('rect', { y: m.t, height: ih, rx: 6, fill: '#eef0f5', opacity: 0, width: gw - 4 }, svg);
    let maxIdx = -1, maxVal = -1;
    if (labelMax && k === 1) series[0].values.forEach((v, i) => { if (v > maxVal) { maxVal = v; maxIdx = i; } });

    labels.forEach((lab, i) => {
      const cx = m.l + gw * i + gw / 2;
      series.forEach((s, j) => {
        const v = s.values[i] || 0;
        const bh = Math.max(0, (v / maxV) * ih);
        const x = cx - groupW / 2 + j * (bw + gap);
        if (bh > 0.5) el('path', { d: topRounded(x, y(v), bw, bh, 4), fill: s.color }, svg);
        if (i === maxIdx && v > 0) {
          const t = el('text', { x: x + bw / 2, y: y(v) - 6, 'text-anchor': 'middle', class: 'ax strong' }, svg);
          t.textContent = fmtValue(v);
        }
      });
      const tx = el('text', { x: cx, y: H - 8, 'text-anchor': 'middle', class: 'ax' }, svg);
      tx.textContent = lab;
    });

    // hover qatlami: har bir guruh ustida kattaroq nishon
    labels.forEach((lab, i) => {
      const gx = m.l + gw * i;
      const hit = el('rect', { x: gx, y: m.t, width: gw, height: ih + m.b, fill: 'transparent', tabindex: 0, 'aria-label': `${lab}: ` + series.map((s) => `${s.name} ${fmtValue(s.values[i] || 0)}`).join(', ') }, svg);
      const show = (cx, cy) => {
        hover.setAttribute('x', gx + 2); hover.setAttribute('opacity', 1);
        showTip(`<strong>${esc(lab)}</strong>` + series.map((s) => `<div><i style="background:${s.color}"></i>${esc(s.name)}<b>${esc(fmtValue(s.values[i] || 0))}</b></div>`).join(''), cx, cy);
      };
      hit.addEventListener('pointermove', (e) => show(e.clientX, e.clientY));
      hit.addEventListener('pointerleave', () => { hover.setAttribute('opacity', 0); hideTip(); });
      hit.addEventListener('focus', () => { const r = hit.getBoundingClientRect(); show(r.left + r.width / 2, r.top + 30); });
      hit.addEventListener('blur', () => { hover.setAttribute('opacity', 0); hideTip(); });
    });
  }

  /* ---------------------------------------------------------------- gorizontal ustunlar */
  function hbars(host, { rows, fmtValue = fmt.int, color = COLORS.out, emptyText = "Ma'lumot yo'q" }) {
    host.classList.add('hbars');
    if (!rows.length) { host.innerHTML = `<div class="empty">${esc(emptyText)}</div>`; return; }
    const max = Math.max(...rows.map((r) => r.value), 1e-9);
    host.innerHTML = rows.map((r) => `
      <div class="hb" tabindex="0" aria-label="${esc(r.label)}: ${esc(r.display ?? fmtValue(r.value))}">
        <div class="hb-label">${r.dot ? `<i class="dot" style="background:${esc(r.dot)}"></i>` : ''}<span>${esc(r.label)}</span>${r.sub ? `<small>${esc(r.sub)}</small>` : ''}</div>
        <div class="hb-track"><div class="hb-bar" style="width:${Math.max(1.5, (r.value / max) * 100)}%;background:${r.color || color}"></div></div>
        <div class="hb-val">${esc(r.display ?? fmtValue(r.value))}</div>
      </div>`).join('');
  }

  /* ---------------------------------------------------------------- bo'lingan chiziq */
  function segmented(host, parts, fmtValue = fmt.int) {
    const total = parts.reduce((a, p) => a + p.value, 0) || 1;
    host.innerHTML = `
      <div class="seg-bar" role="img" aria-label="${esc(parts.map((p) => `${p.label} ${fmtValue(p.value)}`).join(', '))}">
        ${parts.map((p) => `<span style="flex:${p.value};background:${p.color}" title="${esc(p.label)}: ${esc(fmtValue(p.value))}"></span>`).join('')}
      </div>
      <div class="legend" style="margin-top:10px">${parts.map((p) => `<span><i style="background:${p.color}"></i>${esc(p.label)} <b>${esc(fmtValue(p.value))}</b> <small>${Math.round((p.value / total) * 100)}%</small></span>`).join('')}</div>`;
  }

  /* ---------------------------------------------------------------- jadval ko'rinishi */
  function table(host, { head, rows }) {
    host.__chart = null;
    host.classList.add('chart-table');
    host.innerHTML = `<div class="table-scroll"><table class="table"><thead><tr>${head.map((h, i) => `<th class="${i ? 'right' : ''}">${esc(h)}</th>`).join('')}</tr></thead>
      <tbody>${rows.map((r) => `<tr>${r.map((c, i) => `<td class="${i ? 'right num' : ''}">${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  }

  // O'lcham o'zgarganda qayta chizish
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver((entries) => {
    entries.forEach((e) => { const h = e.target; const w = Math.round(e.contentRect.width); if (h.__chart && h.__w !== w) { h.__w = w; h.__chart(); } });
  }) : null;
  function watch(host) { ro?.observe(host); }

  window.Charts = { COLORS, columns, hbars, segmented, table, watch, hideTip };
})();
