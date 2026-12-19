/* Buyurtma kuzatuvi: yo'l chizig'i (marshrut), taxminiy joylashuv va bosqichlar. */
import { esc, fmtDateTime, fmtRange, icon, modeIcon, fmtNum, statusPill } from './common.js';

function etaText(t) {
  if (t.status === 'delivered') return `Yetkazildi: ${fmtDateTime(t.delivered_at)}`;
  if (t.status === 'cancelled') return 'Buyurtma bekor qilingan';
  const range = fmtRange(t.eta.from, t.eta.to);
  const left = t.eta.days_left;
  let hint = '';
  if (left !== null) hint = left > 1 ? `${left} kun qoldi` : left === 1 ? 'ertaga' : left === 0 ? 'bugun kutilmoqda' : 'muddat o\'tdi, aniqlashtirilmoqda';
  return { range, hint };
}

function routeHTML(position, status, mode) {
  const pts = position.route;
  const frac = status === 'delivered' ? 1 : (position.fraction ?? (status === 'in_transit' ? 0.02 : 0));
  const pct = Math.round(frac * 1000) / 10;
  const dots = pts.map((p, i) => {
    const passed = p.at <= frac + 0.001;
    const side = i % 2 === 0 ? 'up' : 'down';
    return `<div class="rt-stop ${passed ? 'passed' : ''} ${side}" style="left:${p.at * 100}%"><i></i><span>${esc(p.name)}</span></div>`;
  }).join('');
  const marker = (status === 'in_transit' || status === 'delivered')
    ? `<div class="rt-vehicle ${status === 'delivered' ? 'arrived' : ''}" style="left:${pct}%">${modeIcon(mode, 18)}</div>` : '';
  return `<div class="route ${mode}" role="img" aria-label="Marshrut: ${esc(pts[0].name)} dan ${esc(pts[pts.length - 1].name)} gacha, ${Math.round(pct)}% bosib o'tilgan">
    <div class="rt-line"><div class="rt-fill" style="width:${pct}%"></div></div>${dots}${marker}</div>`;
}

/**
 * @param {HTMLElement} host
 * @param {{code:string, country_name:string, mode:string, mode_label?:string, tracking:object, boxes?:number, total_kg?:number}} data
 */
export function renderTracking(host, data, { compact = false } = {}) {
  const t = data.tracking;
  const eta = etaText(t);
  const pos = t.position;
  let where = '';
  if (t.status === 'in_transit' && pos.current) {
    const km = pos.remaining_km != null ? `, manzilgacha taxminan ${fmtNum(pos.remaining_km)} km` : '';
    where = `<p class="where">${icon('pin', 16)}<span>Taxminiy joylashuv: <strong>${esc(pos.current)}</strong> hududida${pos.next && pos.next !== pos.current ? `, keyingi: ${esc(pos.next)}` : ''}${km}.</span></p>`;
    if (t.last_reported_location) {
      where += `<p class="where reported">${icon('check', 16)}<span>Oxirgi xabar (${fmtDateTime(t.last_reported_location.at)}): <strong>${esc(t.last_reported_location.location)}</strong>${t.last_reported_location.note ? ' — ' + esc(t.last_reported_location.note) : ''}</span></p>`;
    }
  }
  const steps = t.steps.map((s) => `
    <li class="step ${s.state}">
      <span class="step-dot">${s.state === 'done' ? icon('check', 14) : ''}</span>
      <div class="step-body">
        <div class="step-title"><strong>${esc(s.label)}</strong>${s.at ? `<time>${fmtDateTime(s.at)}</time>` : ''}</div>
        <p>${esc(s.state === 'pending' ? s.hint : (s.note || s.hint))}${s.location ? ` <span class="loc">${icon('pin', 13)} ${esc(s.location)}</span>` : ''}</p>
      </div>
    </li>`).join('');

  const etaBlock = typeof eta === 'string'
    ? `<div class="eta"><span class="eta-main">${esc(eta)}</span></div>`
    : `<div class="eta"><span class="eta-label">Taxminiy yetib borish</span><span class="eta-main">${esc(eta.range)}</span>${eta.hint ? `<span class="eta-hint">${esc(eta.hint)}</span>` : ''}</div>`;

  host.innerHTML = `
    <div class="trk ${compact ? 'trk-compact' : ''}">
      <header class="trk-head">
        <div>
          <div class="trk-code">${esc(data.code)}</div>
          <div class="trk-meta">${modeIcon(data.mode, 16)}<span>Toshkent dan ${esc(data.country_name)}ga, ${esc(data.mode_label || '')}</span></div>
        </div>
        ${statusPill(t.status, t.status_label)}
      </header>
      <div class="trk-eta-row">${etaBlock}
        <div class="trk-progress" aria-label="Bajarilish ${t.progress}%"><div style="width:${t.progress}%"></div><span>${t.progress}%</span></div>
      </div>
      ${t.status === 'cancelled' ? '' : routeHTML(pos, t.status, data.mode)}
      ${where}
      ${compact ? '' : `<ol class="steps">${steps}</ol>`}
      <p class="trk-note">Joylashuv jadval bo'yicha taxminiy hisoblanadi va dispetcher xabarlari bilan yangilanadi.</p>
    </div>`;
}
