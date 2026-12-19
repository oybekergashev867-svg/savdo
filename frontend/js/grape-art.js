/* Uzum boshog'ini SVG ko'rinishida chizadi — har bir nav o'z rangi va shakliga ega.
   Tashqi rasm kerak emas: tez yuklanadi va rangi navga qarab o'zgaradi. */

function hexToRgb(hex) {
  const h = hex.replace('#', '');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
}
function toHex([r, g, b]) {
  return '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
}
export function mix(hex, other, amount) {
  const a = hexToRgb(hex), b = hexToRgb(other);
  return toHex(a.map((v, i) => v + (b[i] - v) * amount));
}
export const lighten = (hex, amt) => mix(hex, '#ffffff', amt);
export const darken = (hex, amt) => mix(hex, '#0b0618', amt);

/** Ranggacha mos yozuv rangi (oq yoki qora) */
export function readableOn(hex) {
  const [r, g, b] = hexToRgb(hex);
  return (r * 299 + g * 587 + b * 114) / 1000 > 150 ? '#161A2E' : '#ffffff';
}

const SHAPES = {
  // qatorlar soni, har qatordagi donalar (yuqoridan pastga), don kengligi/balandligi nisbati
  round: { rows: [5, 6, 5, 4, 3, 2, 1], rx: 1, ry: 1 },
  oval: { rows: [4, 5, 5, 4, 3, 2, 1], rx: 0.86, ry: 1.12 },
  long: { rows: [3, 4, 4, 4, 3, 3, 2, 2, 1], rx: 0.8, ry: 1.18 },
};

let uid = 0;

/**
 * @param {{color:string, shape?:'round'|'oval'|'long', size?:number, seed?:number}} o
 * @returns {string} SVG matni
 */
export function grapeSVG({ color = '#6b3a78', shape = 'round', size = 120, seed = 1 } = {}) {
  const id = `g${++uid}`;
  const spec = SHAPES[shape] || SHAPES.round;
  const rowsN = spec.rows.length;
  const r = shape === 'long' ? 7.2 : 8.2;
  const stepY = r * 1.62 * spec.ry;
  const maxCount = Math.max(...spec.rows);
  const width = maxCount * r * 2 * spec.rx + r * 2;
  const height = rowsN * stepY + r * 2 + 16;

  // oddiy deterministik "tasodif"
  let s = seed * 9301 + 49297;
  const rnd = () => ((s = (s * 9301 + 49297) % 233280) / 233280);

  const light = lighten(color, 0.38);
  const dark = darken(color, 0.34);
  const berries = [];
  spec.rows.forEach((count, row) => {
    const y = 18 + r + row * stepY;
    const span = (count - 1) * r * 2 * spec.rx * 0.98;
    for (let i = 0; i < count; i++) {
      const x = width / 2 - span / 2 + i * r * 2 * spec.rx * 0.98 + (rnd() - 0.5) * 1.4;
      const yy = y + (rnd() - 0.5) * 1.4;
      berries.push(
        `<ellipse cx="${x.toFixed(1)}" cy="${yy.toFixed(1)}" rx="${(r * spec.rx).toFixed(1)}" ry="${(r * spec.ry).toFixed(1)}" fill="url(#${id})"/>` +
        `<ellipse cx="${(x - r * 0.28).toFixed(1)}" cy="${(yy - r * 0.34 * spec.ry).toFixed(1)}" rx="${(r * 0.26).toFixed(1)}" ry="${(r * 0.18).toFixed(1)}" fill="#fff" opacity=".42"/>`,
      );
    }
  });

  const cx = width / 2;
  return `<svg class="grape-art" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width.toFixed(0)} ${height.toFixed(0)}" width="${size}" height="${(size * height / width).toFixed(0)}" role="img" aria-label="Uzum boshog'i">
  <defs><radialGradient id="${id}" cx="35%" cy="30%" r="80%">
    <stop offset="0" stop-color="${light}"/><stop offset=".55" stop-color="${color}"/><stop offset="1" stop-color="${dark}"/>
  </radialGradient></defs>
  <path d="M${cx} 0 C${cx} 8 ${cx - 1} 12 ${cx + 1} 20" stroke="#5b4a2e" stroke-width="2.6" fill="none" stroke-linecap="round"/>
  <path d="M${cx + 1} 5 C${cx + 8} -1 ${cx + 17} 1 ${cx + 19} 6 C${cx + 11} 10 ${cx + 5} 9 ${cx + 1} 5z" fill="#2D7A4F"/>
  <path d="M${cx + 2} 5.4 C${cx + 8} 5.8 ${cx + 13} 5.6 ${cx + 17} 6" stroke="#1f5a3a" stroke-width=".8" fill="none"/>
  ${berries.join('')}
</svg>`;
}
