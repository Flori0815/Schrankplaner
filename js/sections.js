// 2D-Schnitte durch die Konstruktion, Bauteile farbig nach Kategorie
import { proj, projBox, dimH, dimV, dimChain } from './svg2d.js?v=52';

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
  stiff:    { n: 'Aussteifung Rückwand (Riegel)', c: '#ea580c' },
  rost:     { n: 'Lattenrost', c: '#a16207' },
  mattress: { n: 'Matratze', c: '#e2e8f0' },
  other:    { n: 'Sonstiges', c: '#d6d3d1' },
};
const ORDER = ['frame', 'side', 'bottom', 'top', 'shelf', 'bedfront', 'bedframe', 'batten', 'rost', 'mattress', 'item', 'back', 'filler', 'crown', 'stiff', 'clad', 'endclad', 'door', 'steel', 'other'];

export { hull };
export function catOf(b) {
  if (b.isDoor) return 'door';
  const n = (b.cut && b.cut.name) || b.label || '';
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
  if (/Riegel|Kreuzstrebe|Stoßleiste/.test(n)) return 'stiff';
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

// konvexe Hülle (2D) und Schnitt einer konvexen Hülle mit einer Geraden
function hull(pts) {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const q of p) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (const q of [...p].reverse()) { while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
function hullCut(h, k, v) {   // Werte der anderen Koordinate, wo die Hülle die Gerade (Koordinate k = v) schneidet
  const o = 1 - k, out = [];
  for (let i = 0; i < h.length; i++) {
    const a = h[i], b = h[(i + 1) % h.length];
    if ((a[k] - v) * (b[k] - v) <= 0 && a[k] !== b[k]) out.push(a[o] + (b[o] - a[o]) * (v - a[k]) / (b[k] - a[k]));
    else if (a[k] === v) out.push(a[o]);
  }
  return out.length ? [Math.min(...out), Math.max(...out)] : null;
}
// Schnitt eines gedrehten Bettteils (Ecken in Weltkoordinaten). planeAxis 0=x, 1=y, 2=z.
// Rückgabe: Polygon [[h, z]] in Schnittkoordinaten (h = waagerechte Koordinate der Ansicht) oder null.
function rotSection(s, b, view, planeAxis, pv, hor) {
  const W = s.room.back;
  // Drehebene: Achse, entlang der sich die Ecken ändern und die nicht die Bettachse ist
  const n = { back: 1, left: 0, right: 0 }[b.bedView];   // Weltachse der Bettbewegung (Tiefe des Laufs)
  const u = 1 - n;
  const pt = (wn, wu) => { const p = [0, 0]; p[n] = wn; p[u] = wu; return p; };
  if (b.rotPlane === 'uz') {   // schräg in der Wandebene (z. B. Kreuzstrebe)
    const Hu = hull(b.corners.map(c => [c[u], c[2]]));
    const nMin = Math.min(...b.corners.map(c => c[n])), nMax = Math.max(...b.corners.map(c => c[n]));
    if (planeAxis === n) { if (pv < nMin || pv > nMax) return null; return Hu.map(([wu, z]) => [hor(...pt(pv, wu)), z]); }
    if (planeAxis === u) {
      const zi = hullCut(Hu, 0, pv); if (!zi) return null;
      const h0 = hor(...pt(nMin, pv)), h1 = hor(...pt(nMax, pv));
      return [[Math.min(h0, h1), zi[0]], [Math.max(h0, h1), zi[0]], [Math.max(h0, h1), zi[1]], [Math.min(h0, h1), zi[1]]];
    }
    return null;
  }
  const H = hull(b.corners.map(c => [c[n], c[2]]));
  const uMin = Math.min(...b.corners.map(c => c[u])), uMax = Math.max(...b.corners.map(c => c[u]));
  if (planeAxis === u) {
    if (pv < uMin || pv > uMax) return null;
    return H.map(([wn, z]) => [hor(...pt(wn, pv)), z]);
  }
  if (planeAxis === n) {
    const zi = hullCut(H, 0, pv); if (!zi) return null;
    const h0 = hor(...pt(pv, uMin)), h1 = hor(...pt(pv, uMax));
    return [[Math.min(h0, h1), zi[0]], [Math.max(h0, h1), zi[0]], [Math.max(h0, h1), zi[1]], [Math.min(h0, h1), zi[1]]];
  }
  return null;
}
function rotHoriz(b, z) {   // waagerechter Schnitt: Rechteck in Weltkoordinaten
  const n = { back: 1, left: 0, right: 0 }[b.bedView], u = 1 - n;
  if (b.rotPlane === 'uz') {
    const Hu = hull(b.corners.map(c => [c[u], c[2]]));
    const ui = hullCut(Hu, 1, z); if (!ui) return null;
    const min = [0, 0], max = [0, 0];
    min[u] = ui[0]; max[u] = ui[1];
    min[n] = Math.min(...b.corners.map(c => c[n])); max[n] = Math.max(...b.corners.map(c => c[n]));
    return { min, max };
  }
  const H = hull(b.corners.map(c => [c[n], c[2]]));
  const di = hullCut(H, 1, z); if (!di) return null;
  const min = [0, 0], max = [0, 0];
  min[n] = di[0]; max[n] = di[1];
  min[u] = Math.min(...b.corners.map(c => c[u])); max[u] = Math.max(...b.corners.map(c => c[u]));
  return { min, max };
}

function solids(sc) {
  return [...sc.boxes.filter(b => !b.noRender), ...sc.doors.map(d => ({ min: d.min, max: d.max, isDoor: true, elemId: d.elemId, label: d.label }))];
}
function tip(b, cat) {
  const e = [0, 1, 2].map(i => r1(b.max[i] - b.min[i]));
  return `<title>${b.pn ? b.pn + ' · ' : ''}${esc(CAT[cat].n)}${b.cut ? ' – ' + esc(b.cut.name) : b.label ? ' – ' + esc(b.label) : ''} (${e.join(' × ')} mm)</title>`;
}
function chain(vals, lo, hi) {
  const v = [...new Set(vals.map(r1))].filter(x => x >= lo - 0.01 && x <= hi + 0.01).sort((a, b) => a - b);
  return v;
}

// Bauteilgruppen für die Maßketten
const G_STRUCT = new Set(['side', 'bottom', 'top', 'back', 'frame', 'filler', 'stiff']);
const G_INNER = new Set(['shelf', 'item', 'bedfront', 'bedframe', 'batten', 'rost', 'mattress', 'steel', 'other']);
const G_FRONT = new Set(['door', 'clad', 'endclad', 'crown']);
// gestaffelte Ketten: Einbauten → Platten/innen → Korpus außen → gesamt mit Fronten
function tieredDims(mine, edges, dir, start, step, ext, extra = []) {
  const of = set => mine.filter(a => set.has(a.cat)).flatMap(edges);
  // Platten: Rückwand, Blenden, Riegel nur in ihrer Dicke bemaßen (sonst zerteilt z. B. die Nut die Seitenwand)
  const PRIMARY = new Set(['side', 'bottom', 'top', 'frame']);
  const st = mine.filter(a => G_STRUCT.has(a.cat)).flatMap(a => { const e = edges(a); return PRIMARY.has(a.cat) || Math.abs(e[1] - e[0]) <= 100 ? e : []; });
  const inn = of(G_INNER), fr = of(G_FRONT);
  const all = [...st, ...inn, ...fr];
  if (!all.length) return { g: '', next: start };
  const sMin = st.length ? Math.min(...st) : Math.min(...all), sMax = st.length ? Math.max(...st) : Math.max(...all);
  const tiers = [];
  if (inn.length) tiers.push(['Einbauten', [...inn.filter(x => x >= sMin - 1 && x <= sMax + 1), sMin, sMax]]);
  if (st.length) tiers.push(['Platten / innen', st]);
  if (st.length) tiers.push(['Korpus außen', [sMin, sMax, ...extra]]);
  if (fr.length) tiers.push(['gesamt mit Fronten', [Math.min(...all), Math.max(...all), ...fr]]);
  let g = '', p = start;
  for (const [lab, vals] of tiers) {
    const vv = [...new Set(vals.map(r1))];
    if (vv.length < 2) continue;
    g += dimChain(vv, dir, p, lab, ext);
    p += step;
  }
  return { g, next: p };
}

// Teilenummern: im Teil, wenn Platz ist, sonst als Positionsnummer mit Hinweislinie daneben
// (Richtung zur Elementmitte, gestaffelt entlang des Teils, ohne Überlappung mit anderen Nummern)
function pnLabels(items) {
  const list = [], seen = new Set();
  for (const it of items) { if (!it.pn || seen.has(it.pn)) continue; seen.add(it.pn); list.push(it); }
  if (!list.length) return '';
  const X0 = Math.min(...list.map(i => i.x0)), X1 = Math.max(...list.map(i => i.x1)), Y0 = Math.min(...list.map(i => i.y0)), Y1 = Math.max(...list.map(i => i.y1));
  const mx = (X0 + X1) / 2, my = (Y0 + Y1) / 2, FS = 32;
  const placed = [], hit = r => placed.some(q => r.x0 < q.x1 && r.x1 > q.x0 && r.y0 < q.y1 && r.y1 > q.y0);
  let g = '';
  // große Teile zuerst (ihre Nummer steht innen und belegt Platz)
  list.sort((a, b) => Math.min(b.x1 - b.x0, b.y1 - b.y0) - Math.min(a.x1 - a.x0, a.y1 - a.y0));
  for (const it of list) {
    const w = it.x1 - it.x0, h = it.y1 - it.y0, tw = it.pn.length * FS * 0.62, th = FS * 1.1;
    const cx = (it.x0 + it.x1) / 2, cy = (it.y0 + it.y1) / 2;
    if (w > tw + 10 && h > th + 6) {
      const r = { x0: cx - tw / 2, x1: cx + tw / 2, y0: cy - th / 2, y1: cy + th / 2 };
      if (!hit(r)) { placed.push(r); g += `<text x="${cx}" y="${cy}" class="pnl" font-size="${FS}" text-anchor="middle" dominant-baseline="central">${it.pn}</text>`; continue; }
    }
    if (h > tw + 10 && w > th + 6) {   // hochkant im Teil
      const r = { x0: cx - th / 2, x1: cx + th / 2, y0: cy - tw / 2, y1: cy + tw / 2 };
      if (!hit(r)) { placed.push(r); g += `<text x="${cx}" y="${cy}" class="pnl" font-size="${FS}" text-anchor="middle" dominant-baseline="central" transform="rotate(-90 ${cx} ${cy})">${it.pn}</text>`; continue; }
    }
    // Positionsnummer außen: Anker auf dem Teil, Versatz senkrecht zum Teil Richtung Elementmitte
    const vert = h >= w;
    let done = false;
    for (const off of [110, 170, 240, 320]) {
      for (const t of [0.5, 0.35, 0.65, 0.2, 0.8, 0.1, 0.9]) {
        const ax = vert ? cx : it.x0 + w * t, ay = vert ? it.y0 + h * t : cy;
        const dx = vert ? (mx >= cx ? 1 : -1) : 0, dy = vert ? 0 : (my >= cy ? 1 : -1);
        const lx = ax + dx * off, ly = ay + dy * off;
        const r = { x0: lx - tw / 2 - 6, x1: lx + tw / 2 + 6, y0: ly - th / 2 - 4, y1: ly + th / 2 + 4 };
        if (hit(r)) continue;
        placed.push(r);
        const ex = lx - dx * (tw / 2 + 8), ey = ly - dy * (th / 2 + 4);
        g += `<g class="pnc"><line x1="${ax}" y1="${ay}" x2="${ex}" y2="${ey}"/><circle cx="${ax}" cy="${ay}" r="6"/><rect x="${r.x0 + 4}" y="${r.y0 + 2}" width="${r.x1 - r.x0 - 8}" height="${r.y1 - r.y0 - 4}" rx="6"/><text x="${lx}" y="${ly}" font-size="${FS}" text-anchor="middle" dominant-baseline="central">${it.pn}</text></g>`;
        done = true; break;
      }
      if (done) break;
    }
  }
  return g;
}

// type: 'quer' (senkrecht zur Zeile), 'laengs' (parallel zur Wand), 'horiz' (waagerecht)
export function renderSection(s, sc, el, type, pos) {
  const view = el.view === 'front' ? 'back' : el.view;
  const all = solids(sc);
  const cut = [];
  let g = '', vb;
  const Hroom = s.room.height;
  if (type === 'quer' || type === 'laengs') {
    const W = s.room.back, Dr = s.room.depth;
    // Schnittebene in Weltkoordinaten
    const planeAxis = type === 'quer' ? (view === 'back' ? 0 : 1) : (view === 'back' ? 1 : 0);
    const pv = type === 'quer' ? (view === 'back' ? pos : view === 'left' ? Dr - pos : pos) : (view === 'back' ? pos : view === 'left' ? pos : W - pos);
    const hor = (x, y) => proj(s, view, x, y)[type === 'quer' ? 1 : 0];
    for (const b of all) {
      if (b.corners) {
        const poly = rotSection(s, b, view, planeAxis, pv, hor);
        if (poly) { const hs = poly.map(q => q[0]), zs = poly.map(q => q[1]); cut.push({ b, poly, p: { u0: Math.min(...hs), u1: Math.max(...hs), d0: Math.min(...hs), d1: Math.max(...hs), z0: Math.min(...zs), z1: Math.max(...zs) }, cat: catOf(b) }); }
        continue;
      }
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
      if (a.poly) { g += `<polygon points="${a.poly.map(q => `${q[0]},${-q[1]}`).join(' ')}" fill="${CAT[a.cat].c}" class="secpart${a.b.elemId === el.id ? '' : ' dim2'}" data-id="${a.b.elemId}">${tip(a.b, a.cat)}</polygon>`; continue; }
      const [x0, x1] = H(a);
      g += `<rect x="${x0}" y="${-a.p.z1}" width="${x1 - x0}" height="${a.p.z1 - a.p.z0}" fill="${CAT[a.cat].c}" class="secpart${a.b.elemId === el.id ? '' : ' dim2'}" data-id="${a.b.elemId}">${tip(a.b, a.cat)}</rect>`;
    }
    // Teilenummern des gewählten Elements
    g += pnLabels(cut.filter(a => a.b.elemId === el.id && a.b.pn).map(a => a.poly
      ? { pn: a.b.pn, x0: a.p.u0, x1: a.p.u1, y0: -a.p.z1, y1: -a.p.z0 }
      : { pn: a.b.pn, x0: H(a)[0], x1: H(a)[1], y0: -a.p.z1, y1: -a.p.z0 }));
    // Seilzug (seitlich neben dem Bettkasten) im Querschnitt
    if (type === 'quer') for (const gl of sc.ropeLines || []) {
      if (gl.view !== view) continue;
      const a = proj(s, view, gl.a[0], gl.a[1]), b2 = proj(s, view, gl.b[0], gl.b[1]);
      g += `<line x1="${a[1]}" y1="${-gl.a[2]}" x2="${b2[1]}" y2="${-gl.b[2]}" class="ropeline"><title>Seil Bett → obere Umlenkrolle (seitlich, vor/hinter der Schnittebene)</title></line><circle cx="${a[1]}" cy="${-gl.a[2]}" r="9" class="ropept"/><circle cx="${b2[1]}" cy="${-gl.b[2]}" r="22" class="ropept"/>`;
    }
    // Maßketten für das gewählte Element
    const mine = cut.filter(a => a.b.elemId === el.id);
    // Fronten des Elements immer mitbemaßen (auch wenn der Schnitt in einer Fuge liegt)
    for (const b of all) if (b.isDoor && b.elemId === el.id && !mine.some(a => a.b === b)) { const p = projBox(s, view, b); mine.push({ b, p, cat: 'door' }); }
    // waagerecht unter dem Boden (Kette unterhalb, gestaffelt), senkrecht rechts neben dem Element
    const th = tieredDims(mine, a => H(a), 'h', 150, 120, 0);
    g += th.g;
    const xr = Math.max(...mine.map(a => H(a)[1]), type === 'quer' ? 0 : el.u0) + 170;
    const plinthTop = mine.filter(a => a.cat === 'frame').map(a => a.p.z1);
    const tv = tieredDims(mine, a => [-a.p.z0, -a.p.z1], 'v', xr, 150, Math.max(...mine.map(a => H(a)[1])) + 10, plinthTop.length ? [-Math.max(...plinthTop)] : []);
    g += tv.g;
    g += dimV(tv.next + 40, 0, -Hroom, `${Hroom}`, 'dim');
    g += `<text x="${tv.next + 40}" y="${-Hroom - 40}" text-anchor="middle" class="dlab">Raum</text>`;
    g += `<text x="${(xmin + xmax) / 2}" y="${-Hroom - 120}" text-anchor="middle" class="title">${type === 'quer' ? `Querschnitt bei ${Math.round(pos)} mm (Wandabwicklung)` : `Längsschnitt ${Math.round(pos)} mm vor der Wand`}</text>`;
    vb = [xmin - 420, -Hroom - 260, Math.max(xmax, tv.next + 200) - xmin + 620, Hroom + 340 + th.next];
  } else {
    for (const b of all) {
      if (b.corners) { const r = rotHoriz(b, pos); if (r) cut.push({ b: { ...b, min: [r.min[0], r.min[1], b.min[2]], max: [r.max[0], r.max[1], b.max[2]] }, cat: catOf(b) }); continue; }
      if (b.min[2] <= pos && pos <= b.max[2]) cut.push({ b, cat: catOf(b) });
    }
    cut.sort((a, b) => ORDER.indexOf(a.cat) - ORDER.indexOf(b.cat));
    // Ausschnitt um das Element
    const mineB = all.filter(b => b.elemId === el.id);
    const ex0 = Math.min(...mineB.map(b => b.min[0])), ex1 = Math.max(...mineB.map(b => b.max[0]));
    const ey0 = Math.min(...mineB.map(b => b.min[1])), ey1 = Math.max(...mineB.map(b => b.max[1]));
    g += `<rect x="-120" y="-120" width="${s.room.back + 240}" height="120" class="secwall"/><rect x="-120" y="0" width="120" height="${s.room.depth}" class="secwall"/><rect x="${s.room.back}" y="0" width="120" height="${s.room.depth}" class="secwall"/>`;
    for (const a of cut) g += `<rect x="${a.b.min[0]}" y="${a.b.min[1]}" width="${a.b.max[0] - a.b.min[0]}" height="${a.b.max[1] - a.b.min[1]}" fill="${CAT[a.cat].c}" class="secpart${a.b.elemId === el.id ? '' : ' dim2'}" data-id="${a.b.elemId}">${tip(a.b, a.cat)}</rect>`;
    const mine = cut.filter(a => a.b.elemId === el.id);
    g += pnLabels(mine.filter(a => a.b.pn).map(a => ({ pn: a.b.pn, x0: a.b.min[0], x1: a.b.max[0], y0: a.b.min[1], y1: a.b.max[1] })));
    const thz = tieredDims(mine, a => [a.b.min[0], a.b.max[0]], 'h', ey1 + 140, 120, ey1 + 10);
    g += thz.g;
    const tvz = tieredDims(mine, a => [a.b.min[1], a.b.max[1]], 'v', ex1 + 170, 150, ex1 + 10);
    g += tvz.g;
    g += `<text x="${(ex0 + ex1) / 2}" y="${ey0 - 200}" text-anchor="middle" class="title">Horizontalschnitt in ${Math.round(pos)} mm Höhe</text>`;
    vb = [ex0 - 700, ey0 - 380, Math.max(ex1 + 400, tvz.next + 250) - ex0 + 700, Math.max(ey1 + 500, thz.next + 150) - ey0 + 380];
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
