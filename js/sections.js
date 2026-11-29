// 2D-Schnitte durch die Konstruktion, Bauteile farbig nach Kategorie
import { proj, projBox, dimH, dimV } from './svg2d.js?v=19';

export const CAT = {
  side:     { n: 'Seitenwand', c: '#e07b39' },
  bottom:   { n: 'Boden', c: '#2f6fdf' },
  top:      { n: 'Deckel', c: '#7c3aed' },
  back:     { n: 'Rückwand (in Nut)', c: '#c9a227' },
  frame:    { n: 'Sockelrahmen / Unterkonstruktion', c: '#4b5563' },
  shelf:    { n: 'Einlegeboden / fester Boden', c: '#16a34a' },
  filler:   { n: 'Blende / Passleiste', c: '#f59e0b' },
  crown:    { n: 'Zierleiste', c: '#db2777' },
  door:     { n: 'Tür / Front (PAX)', c: '#94a3b8' },
  item:     { n: 'KOMPLEMENT-Einsatz', c: '#cbd5e1' },
  bedframe: { n: 'Bettrahmen (Zargen)', c: '#0d9488' },
  bedfront: { n: 'Bett-Bodenplatte', c: '#0284c7' },
  clad:     { n: 'Bettfront (PAX-Tür)', c: '#64748b' },
  endclad:  { n: 'Abschlusswange (PAX-Tür, Zuschnitt)', c: '#0891b2' },
  batten:   { n: 'Auflageleiste', c: '#7c2d12' },
  steel:    { n: 'Stahlachse (Rundstahl)', c: '#111827' },
  rost:     { n: 'Lattenrost', c: '#a16207' },
  mattress: { n: 'Matratze', c: '#e2e8f0' },
  other:    { n: 'Sonstiges', c: '#d6d3d1' },
};
const ORDER = ['frame', 'side', 'bottom', 'top', 'shelf', 'bedfront', 'bedframe', 'batten', 'rost', 'mattress', 'item', 'back', 'filler', 'crown', 'clad', 'endclad', 'door', 'steel', 'other'];

export function catOf(b) {
  if (b.isDoor) return 'door';
  const n = (b.cut && b.cut.name) || '';
  switch (b.mat) {
    case 'item': return 'item';
    case 'rost': return 'rost';
    case 'mattress': return 'mattress';
    case 'clad': return 'clad';
    case 'endclad': return 'endclad';
    case 'bedfront': return 'bedfront';
    case 'crown': return 'crown';
    case 'filler': return 'filler';
    case 'back': case 'oakback': return 'back';
    case 'steel': return 'steel';
  }
  if (b.bedPart && b.mat === 'frame') return 'batten';
  if (/Klappbett/.test(n)) return 'bedframe';
  if (b.mat === 'frame' || /Sockelrahmen|Sockelblende/.test(n)) return 'frame';
  if (/Seite/.test(n)) return 'side';
  if (/Einlegeboden|Eckboden|Konstruktionsboden|\(EB\)|Fester Boden/.test(n)) return 'shelf';
  if (/Deckel/.test(n)) return 'top';
  if (/Boden/.test(n)) return 'bottom';
  return 'other';
}

const r1 = v => Math.round(v * 10) / 10;
const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;');

function solids(sc) {
  return [...sc.boxes, ...sc.doors.map(d => ({ min: d.min, max: d.max, isDoor: true, elemId: d.elemId, label: d.label }))];
}
function tip(b, cat) {
  const e = [0, 1, 2].map(i => r1(b.max[i] - b.min[i]));
  return `<title>${esc(CAT[cat].n)}${b.cut ? ' – ' + esc(b.cut.name) : b.label ? ' – ' + esc(b.label) : ''} (${e.join(' × ')} mm)</title>`;
}
function chain(vals, lo, hi) {
  const v = [...new Set(vals.map(r1))].filter(x => x >= lo - 0.01 && x <= hi + 0.01).sort((a, b) => a - b);
  return v;
}

// type: 'quer' (senkrecht zur Zeile), 'laengs' (parallel zur Wand), 'horiz' (waagerecht)
export function renderSection(s, sc, el, type, pos) {
  const view = el.view === 'front' ? 'back' : el.view;
  const all = solids(sc);
  const cut = [];
  let g = '', vb;
  const Hroom = s.room.height;
  if (type === 'quer' || type === 'laengs') {
    for (const b of all) {
      const p = projBox(s, view, b);
      if (type === 'quer' ? (p.u0 <= pos && pos <= p.u1) : (p.d0 <= pos && pos <= p.d1)) cut.push({ b, p, cat: catOf(b) });
    }
    cut.sort((a, b) => ORDER.indexOf(a.cat) - ORDER.indexOf(b.cat));
    const H = (a) => type === 'quer' ? [a.p.d0, a.p.d1] : [a.p.u0, a.p.u1];
    // Rahmen: Wand, Boden, Decke
    const xmin = type === 'quer' ? -150 : el.u0 - 700, xmax = type === 'quer' ? Math.max(el.D + 600, ...cut.map(a => H(a)[1] + 200)) : el.u1 + 700;
    g += `<rect x="${xmin}" y="${-Hroom}" width="${xmax - xmin}" height="${Hroom}" class="secbg"/>`;
    if (type === 'quer') g += `<rect x="-120" y="${-Hroom - 60}" width="120" height="${Hroom + 60}" class="secwall"/>`;
    g += `<rect x="${xmin}" y="0" width="${xmax - xmin}" height="60" class="secwall"/><rect x="${xmin}" y="${-Hroom - 60}" width="${xmax - xmin}" height="60" class="secwall"/>`;
    for (const a of cut) {
      const [x0, x1] = H(a);
      g += `<rect x="${x0}" y="${-a.p.z1}" width="${x1 - x0}" height="${a.p.z1 - a.p.z0}" fill="${CAT[a.cat].c}" class="secpart${a.b.elemId === el.id ? '' : ' dim2'}" data-id="${a.b.elemId}">${tip(a.b, a.cat)}</rect>`;
    }
    // Maßketten für das gewählte Element
    const mine = cut.filter(a => a.b.elemId === el.id);
    const lo = type === 'quer' ? -1 : el.u0, hi = type === 'quer' ? el.D + 400 : el.u1;
    const hs = chain(mine.flatMap(a => H(a)), lo, hi);
    for (let i = 1; i < hs.length; i++) g += dimH(hs[i - 1], hs[i], 160 + (i % 2) * 70, r1(hs[i] - hs[i - 1]), 'dim sdim');
    const zs = chain(mine.flatMap(a => [a.p.z0, a.p.z1]), 0, Hroom);
    const xr = Math.max(...mine.map(a => H(a)[1]), lo) + 140;
    for (let i = 1; i < zs.length; i++) g += dimV(xr + (i % 2) * 90, -zs[i - 1], -zs[i], r1(zs[i] - zs[i - 1]), 'dim sdim');
    g += dimV(xr + 260, 0, -Hroom, `${Hroom}`, 'dim');
    g += `<text x="${(xmin + xmax) / 2}" y="${-Hroom - 120}" text-anchor="middle" class="title">${type === 'quer' ? `Querschnitt bei ${Math.round(pos)} mm (Wandabwicklung)` : `Längsschnitt ${Math.round(pos)} mm vor der Wand`}</text>`;
    vb = [xmin - 200, -Hroom - 260, xmax - xmin + 900, Hroom + 600];
  } else {
    for (const b of all) if (b.min[2] <= pos && pos <= b.max[2]) cut.push({ b, cat: catOf(b) });
    cut.sort((a, b) => ORDER.indexOf(a.cat) - ORDER.indexOf(b.cat));
    // Ausschnitt um das Element
    const mineB = all.filter(b => b.elemId === el.id);
    const ex0 = Math.min(...mineB.map(b => b.min[0])), ex1 = Math.max(...mineB.map(b => b.max[0]));
    const ey0 = Math.min(...mineB.map(b => b.min[1])), ey1 = Math.max(...mineB.map(b => b.max[1]));
    g += `<rect x="-120" y="-120" width="${s.room.back + 240}" height="120" class="secwall"/><rect x="-120" y="0" width="120" height="${s.room.depth}" class="secwall"/><rect x="${s.room.back}" y="0" width="120" height="${s.room.depth}" class="secwall"/>`;
    for (const a of cut) g += `<rect x="${a.b.min[0]}" y="${a.b.min[1]}" width="${a.b.max[0] - a.b.min[0]}" height="${a.b.max[1] - a.b.min[1]}" fill="${CAT[a.cat].c}" class="secpart${a.b.elemId === el.id ? '' : ' dim2'}" data-id="${a.b.elemId}">${tip(a.b, a.cat)}</rect>`;
    const mine = cut.filter(a => a.b.elemId === el.id);
    const xs = chain(mine.flatMap(a => [a.b.min[0], a.b.max[0]]), ex0, ex1);
    for (let i = 1; i < xs.length; i++) g += dimH(xs[i - 1], xs[i], ey1 + 120 + (i % 2) * 70, r1(xs[i] - xs[i - 1]), 'dim sdim');
    const ys = chain(mine.flatMap(a => [a.b.min[1], a.b.max[1]]), ey0, ey1);
    for (let i = 1; i < ys.length; i++) g += dimV(ex1 + 140 + (i % 2) * 90, ys[i - 1], ys[i], r1(ys[i] - ys[i - 1]), 'dim sdim');
    g += `<text x="${(ex0 + ex1) / 2}" y="${ey0 - 200}" text-anchor="middle" class="title">Horizontalschnitt in ${Math.round(pos)} mm Höhe</text>`;
    vb = [ex0 - 600, ey0 - 380, ex1 - ex0 + 1300, ey1 - ey0 + 900];
  }
  const cats = [...new Set(cut.map(a => a.cat))].sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));
  const legend = cats.map(c => `<span class="lg"><i style="background:${CAT[c].c}"></i>${CAT[c].n}</span>`).join('');
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" class="draw" data-vb="${vb.join(' ')}">${g}</svg>`, legend };
}

// Lage des Schnitts im Element (Standard: Mitte)
export function sectionRange(s, el, type) {
  if (type === 'quer') return [el.u0, el.u1, (el.u0 + el.u1) / 2];
  if (type === 'laengs') { const g = +s.room.gap || 0; return [g, g + el.D + 40, g + el.D / 2]; }
  return [0, s.room.height, 1000];
}
