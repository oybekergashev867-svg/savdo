/* UzGrape — Live Tracking vidjeti: bosqichlar, yo'l chizig'i, taxminiy joylashuv, tarix */
(function () {
  'use strict';
  const { html, raw, icon, fmt, statusBadge } = UG;
  const STEP_ICON = { new: 'file', packing: 'package', customs: 'shield', in_transit: 'truck', delivered: 'checkc' };

  function etaBlock(t) {
    const e = t.eta || {};
    if (t.cancelled) return html`<div class="trk-eta"><small>Holat</small><strong>Bekor qilingan</strong></div>`;
    if (t.status === 'delivered') {
      return html`<div class="trk-eta"><small>Yetkazildi</small><strong>${fmt.date(t.delivered_at)}</strong></div>`;
    }
    let sub = '';
    if (e.days_left !== null && e.days_left !== undefined) {
      sub = e.days_left > 1 ? `${e.days_left} kundan so'ng` : e.days_left === 1 ? 'Ertaga' : e.days_left === 0 ? 'Bugun kutilmoqda' : `Muddatdan ${-e.days_left} kun o'tdi`;
    }
    return html`<div class="trk-eta"><small>Yetib borish sanasi</small><strong>${fmt.range(e.from, e.to)}</strong>${sub ? html`<span>${sub}</span>` : ''}</div>`;
  }

  function steps(t) {
    return html`<ol class="trk-steps">${t.steps.map((s) => html`
      <li class="${s.state}">
        <span class="trk-node">${icon(s.state === 'done' ? 'check' : STEP_ICON[s.key], 18)}</span>
        <span class="trk-name">${s.label}</span>
        <span class="trk-when">${s.at ? fmt.dateTime(s.at) : s.state === 'active' ? 'Hozir' : 'Kutilmoqda'}</span>
      </li>`)}</ol>`;
  }

  function route(t) {
    if (t.cancelled || !t.waypoints?.length) return '';
    const p = t.position;
    const showMarker = p && (t.status === 'in_transit' || t.status === 'delivered');
    const fraction = p ? p.fraction : 0;
    const mode = t.mode === 'air' ? 'plane' : 'truck';
    const reached = (at) => (p ? fraction >= at - 0.001 : false);
    const last = t.waypoints.length - 1;
    return html`
      <div class="trk-route" aria-label="Yo'l xaritasi">
        <div class="trk-line"><div class="trk-fill" style="width:${(fraction * 100).toFixed(1)}%"></div>
          ${t.waypoints.map((w, i) => html`<i class="wp ${reached(w.at) ? 'reached' : ''}" style="left:${(w.at * 100).toFixed(1)}%"></i>`)}
          ${showMarker ? html`<span class="trk-vehicle" style="left:${(fraction * 100).toFixed(1)}%">${icon(mode, 18)}</span>` : ''}
        </div>
        <div class="trk-wps">${t.waypoints.map((w, i) => html`<span class="${i === 0 || i === last ? 'end' : 'mid'}" style="left:${(w.at * 100).toFixed(1)}%">${w.name}</span>`)}</div>
      </div>
      ${p && t.status === 'in_transit' ? html`
        <p class="trk-where">${icon('pin', 16)}<span><b>${p.current}</b> dan <b>${p.next}</b> tomon · qolgan masofa taxminan <b>${fmt.int(p.remaining_km)} km</b></span></p>
        <p class="hint">Joylashuv yo'l jadvali bo'yicha taxminiy hisoblangan.</p>` : ''}
      ${t.last_reported_location ? html`
        <p class="trk-where reported">${icon('flag', 16)}<span>Oxirgi xabar: <b>${t.last_reported_location.location}</b> · ${fmt.dateTime(t.last_reported_location.at)}${t.last_reported_location.note ? html` — ${t.last_reported_location.note}` : ''}</span></p>` : ''}`;
  }

  function events(list) {
    if (!list?.length) return '';
    return html`<div class="trk-log"><h4>Voqealar tarixi</h4>
      <ul>${list.map((e) => html`<li><span class="when">${fmt.dateTime(e.at)}</span><span><b>${e.label}</b>${e.location ? html` · ${icon('pin', 13)} ${e.location}` : ''}<br><small>${e.note}</small></span></li>`)}</ul></div>`;
  }

  function render(t, { events: evs, hint = true } = {}) {
    const current = t.steps.find((s) => s.state === 'active') || t.steps[t.steps.length - 1];
    return html`
      <div class="trk">
        <div class="trk-head">
          <div>
            ${statusBadge(t.status, t.status_label)}
            <p class="trk-hint">${t.cancelled ? 'Buyurtma bekor qilindi, mahsulot omborga qaytarildi.' : hint ? current.hint : ''}</p>
          </div>
          ${etaBlock(t)}
        </div>
        ${t.cancelled ? '' : steps(t)}
        ${route(t)}
        ${events(evs)}
      </div>`;
  }

  window.Tracker = { render };
})();
