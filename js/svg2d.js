import { INTERIOR } from './catalog.js?v=44';
import { WALLS, WALL_NAMES, wallLen, roomGeo } from './build.js?v=44';

const NS = 'http://www.w3.org/2000/svg';
export const MAT = {
  mpx: ['#e6cc9f', '#8a6a3a'], oak: ['#c69455', '#6f4a22'], oakback: ['#d8b783', '#7a5a30'], endclad: ['#f3f2ee', '#777'], steel: ['#6b7280', '#1f2937'], back: ['#f1e4c8', '#b39a6e'], frame: ['#c9a873', '#7d6238'], filler: ['#e9d4aa', '#8a6a3a'],
  crown: ['#dcc08f', '#7d6238'], bedfront: ['#dcc093', '#7d6238'], rost: ['#c49a5c', '#7d5a2a'], mattress: ['#e7ecf2', '#9aa6b4'],
};
const f1 = v => Math.round(v);
function hull2(pts) {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const q of p) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (const q of [...p].reverse()) { while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}

// Profil-Details einer Front (lokal: a entlang Breite, b entlang Höhe, z nach außen)
export function profileParts(prof, w, h) {
  const out = [];
  if (!prof || prof.type === 'flat') return out;
  if (prof.type === 'frame') {
    const fw = Math.min(prof.frameW || 70, w / 4);
    out.push({ a0: 0, a1: fw, b0: 0, b1: h, z0: 0, z1: 5, kind: 'bar' }, { a0: w - fw, a1: w, b0: 0, b1: h, z0: 0, z1: 5, kind: 'bar' },
      { a0: fw, a1: w - fw, b0: h - fw, b1: h, z0: 0, z1: 5, kind: 'bar' }, { a0: fw, a1: w - fw, b0: 0, b1: fw, z0: 0, z1: 5, kind: 'bar' });
  } else if (prof.type === 'grooves') {
    const n = Math.max(2, Math.round(w / 62));
    for (let i = 1; i < n; i++) { const a = i * w / n; out.push({ a0: a - 2.5, a1: a + 2.5, b0: 0, b1: h, z0: 0, z1: 0.6, kind: 'groove' }); }
  } else if (prof.type === 'mirror') {
    out.push({ a0: 30, a1: w - 30, b0: 30, b1: h - 30, z0: 0, z1: 1, kind: 'glass' });
  }
  return out;
}
function profileSVG(prof, x0, y0, w, h) {
  // x0,y0 = linke obere Ecke im SVG, h nach unten
  return profileParts(prof, w, h).map(p => {
    const x = x0 + p.a0, y = y0 + (h - p.b1), ww = p.a1 - p.a0, hh = p.b1 - p.b0;
    if (p.kind === 'bar') return `<rect x="${x}" y="${y}" width="${ww}" height="${hh}" class="pbar"/>`;
    if (p.kind === 'groove') return `<line x1="${x + ww / 2}" y1="${y}" x2="${x + ww / 2}" y2="${y + hh}" class="pgroove"/>`;
    return `<rect x="${x}" y="${y}" width="${ww}" height="${hh}" class="pglass"/>`;
  }).join('');
}
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');

export function proj(s, key, x, y) {
  const W = s.room.back, D = s.room.depth;
  if (key === 'back') return [x, y];
  if (key === 'left') return [D - y, x];
  if (key === 'right') return [y, W - x];
  return [W - x, D - y];
}
export function projBox(s, key, b) {
  const a = proj(s, key, b.min[0], b.min[1]), c = proj(s, key, b.max[0], b.max[1]);
  return { u0: Math.min(a[0], c[0]), u1: Math.max(a[0], c[0]), d0: Math.min(a[1], c[1]), d1: Math.max(a[1], c[1]), z0: b.min[2], z1: b.max[2] };
}

export function dimH(x0, x1, y, text, cls = 'dim') {
  if (x1 - x0 < 1) return '';
  return `<g class="${cls}"><line x1="${x0}" y1="${y}" x2="${x1}" y2="${y}"/><line x1="${x0}" y1="${y - 25}" x2="${x0}" y2="${y + 25}"/><line x1="${x1}" y1="${y - 25}" x2="${x1}" y2="${y + 25}"/>` +
    `<text x="${(x0 + x1) / 2}" y="${y - 14}" text-anchor="middle">${text}</text></g>`;
}
export function dimV(x, y0, y1, text, cls = 'dim') {
  if (Math.abs(y1 - y0) < 1) return '';
  const ym = (y0 + y1) / 2;
  return `<g class="${cls}"><line x1="${x}" y1="${y0}" x2="${x}" y2="${y1}"/><line x1="${x - 25}" y1="${y0}" x2="${x + 25}" y2="${y0}"/><line x1="${x - 25}" y1="${y1}" x2="${x + 25}" y2="${y1}"/>` +
    `<text x="${x - 14}" y="${ym}" text-anchor="middle" transform="rotate(-90 ${x - 14} ${ym})">${text}</text></g>`;
}

const r1d = v => Math.round(v * 10) / 10;
// Maßkette als eine Linie mit Teilungsstrichen; kleine Abschnitte: Zahl gestaffelt nach außen.
// dir 'h': Kette waagerecht bei y = pos (außen = +y), 'v': senkrecht bei x = pos (außen = +x), Werte in SVG-Koordinaten
// ext: Bezugslinie (Bauteilkante), von der dünne Hilfslinien zur Kette laufen
const CH = 17;   // Zeichenbreite (Schrift 30)
export function dimChain(vals, dir, pos, label, ext, cls = 'dim sdim') {
  const v = [...new Set(vals.map(r1d))].sort((a, b) => a - b);
  if (v.length < 2) return '';
  let g = `<g class="${cls}">`;
  const L = (a, b, c, d, k = '') => `<line x1="${a}" y1="${b}" x2="${c}" y2="${d}"${k}/>`;
  if (dir === 'h') {
    g += L(v[0], pos, v[v.length - 1], pos);
    for (const x of v) { g += L(x, pos - 18, x, pos + 18); if (ext !== undefined) g += L(x, ext, x, pos + 22, ' class="ext"'); }
    let lastEnd = -Infinity, lvl = 0;
    for (let i = 1; i < v.length; i++) {
      const a = v[i - 1], b = v[i], txt = String(r1d(b - a)), w = txt.length * CH, mid = (a + b) / 2;
      const fits = b - a > w + 16;
      lvl = fits ? 0 : (mid - w / 2 < lastEnd + 8 ? lvl + 1 : 1);
      if (lvl > 3) lvl = 1;
      const y = fits ? pos - 12 : pos + 46 + (lvl - 1) * 34;
      g += `<text x="${mid}" y="${y}" text-anchor="middle">${txt}</text>`;
      lastEnd = mid + w / 2;
    }
    if (label) g += `<text x="${v[v.length - 1] + 40}" y="${pos + 10}" text-anchor="start" class="dlab">${label}</text>`;
  } else {
    g += L(pos, v[0], pos, v[v.length - 1]);
    for (const y of v) { g += L(pos - 18, y, pos + 18, y); if (ext !== undefined) g += L(ext, y, pos + 22, y, ' class="ext"'); }
    let lastEnd = -Infinity, lvl = 0;
    for (let i = 1; i < v.length; i++) {
      const a = v[i - 1], b = v[i], txt = String(r1d(b - a)), w = txt.length * CH, mid = (a + b) / 2;
      const fits = b - a > w + 16;
      lvl = fits ? 0 : (mid - w / 2 < lastEnd + 8 ? lvl + 1 : 1);
      if (lvl > 3) lvl = 1;
      if (fits) g += `<text x="${pos - 12}" y="${mid}" text-anchor="middle" transform="rotate(-90 ${pos - 12} ${mid})">${txt}</text>`;
      else g += `<text x="${pos + 30 + (lvl - 1) * 60}" y="${mid + 10}" text-anchor="start">${txt}</text>`;
      lastEnd = mid + w / 2;
    }
    if (label) g += `<text x="${pos + 8}" y="${v[0] - 30}" text-anchor="start" class="dlab" transform="rotate(-90 ${pos + 8} ${v[0] - 30})">${label}</text>`;
  }
  return g + '</g>';
}


export const DEFS = `<defs><pattern id="hatch" width="60" height="60" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="60" stroke="#9a8f80" stroke-width="6"/></pattern></defs>`;

// Öffnungen und Möbel einer Wand in Abwicklungskoordinaten
function wallFeatures(s, key) {
  const G = roomGeo(s), R = s.room;
  let g = '';
  if (key === 'left') {
    const u0 = R.depth - G.door.y1, u1 = R.depth - G.door.y0;
    g += `<rect x="${u0}" y="${-R.door.height}" width="${u1 - u0}" height="${R.door.height}" class="opening"/><text x="${(u0 + u1) / 2}" y="${-R.door.height / 2}" text-anchor="middle" class="label">Tür</text>`;
    g += dimH(u0, u1, -R.door.height - 60, `${R.door.width}`, 'dim odim') + dimH(u1, R.depth, -R.door.height - 60, `${f1(G.door.y0)}`, 'dim odim') + dimH(0, u0, -R.door.height - 60, `${f1(R.depth - G.door.y1)}`, 'dim odim');
  }
  if (key === 'front') {
    let last = 0;
    const ws = [...G.windows].sort((a, b) => (R.back - b.x1) - (R.back - a.x1));
    for (const w of ws) {
      const u0 = R.back - w.x1, u1 = R.back - w.x0;
      g += `<rect x="${u0}" y="${-(w.sill + w.height)}" width="${u1 - u0}" height="${w.height}" class="window"/>`;
      g += dimH(last, u0, -(w.sill + w.height) - 60, `${f1(u0 - last)}`, 'dim odim') + dimH(u0, u1, -(w.sill + w.height) - 60, `${f1(u1 - u0)}`, 'dim odim');
      last = u1;
    }
    if (ws.length) g += dimH(last, R.back, -(ws[0].sill + ws[0].height) - 60, `${f1(R.back - last)}`, 'dim odim');
    for (const k of G.desks) {
      const u0 = R.back - k.x1, u1 = R.back - k.x0;
      g += `<rect x="${u0}" y="${-k.height}" width="${u1 - u0}" height="40" class="desk"/><rect x="${u0 + 30}" y="${-k.height + 40}" width="50" height="${k.height - 40}" class="desk"/><rect x="${u1 - 80}" y="${-k.height + 40}" width="50" height="${k.height - 40}" class="desk"/>`;
      g += `<text x="${(u0 + u1) / 2}" y="${-k.height - 30}" text-anchor="middle" class="small">Schreibtisch ${k.width / 10}×${k.depth / 10}</text>`;
    }
  }
  return g;
}

// ---------------- Frontansicht (abgewickelt) ----------------
export function renderFront(s, sc, selId, mode) {
  const d = sc.d, gapW = 700;
  let off = 0, out = '';
  const H = s.room.height;
  for (const key of WALLS) {
    const L = wallLen(s, key);
    let g = `<g transform="translate(${off},0)">`;
    g += `<rect x="0" y="${-H}" width="${L}" height="${H}" class="wall"/>`;
    g += `<text x="${L / 2}" y="${-H - 120}" class="title" text-anchor="middle">${WALL_NAMES[key]} (${L} mm)</text>`;
    g += wallFeatures(s, key);
    const items = [];
    for (const b of sc.boxes) if (b.views.includes(key)) items.push({ b, p: projBox(s, key, b) });
    if (mode === 'doors') for (const dr of sc.doors) if (dr.view === key) items.push({ door: dr, p: projBox(s, key, dr) });
    items.sort((a, c) => (a.p.d1 - c.p.d1) || (a.p.d0 - c.p.d0));
    for (const it of items) {
      const p = it.p;
      if (it.door) {
        const dr = it.door;
        const hingeU = proj(s, key, dr.hinge[0], dr.hinge[1])[0];
        const hl = Math.abs(hingeU - p.u0) < Math.abs(hingeU - p.u1);
        const xh = hl ? p.u0 : p.u1, xf = hl ? p.u1 : p.u0;
        g += `<g class="door${dr.elemId === selId ? ' sel' : ''}" data-id="${dr.elemId}"><rect x="${p.u0}" y="${-p.z1}" width="${p.u1 - p.u0}" height="${p.z1 - p.z0}" fill="${dr.color}"/>` + profileSVG(dr.profile, p.u0, -p.z1, p.u1 - p.u0, p.z1 - p.z0) +
          `<polyline points="${xh},${-p.z1} ${xf},${-(p.z0 + p.z1) / 2} ${xh},${-p.z0}" class="swing"/>` +
          `<text x="${(p.u0 + p.u1) / 2}" y="${-p.z0 - 80}" text-anchor="middle" class="small">${esc(dr.label)}</text></g>`;
        continue;
      }
      const b = it.b;
      if (b.mat === 'item') {
        const cat = INTERIOR[b.kind];
        g += `<rect x="${p.u0}" y="${-p.z1}" width="${p.u1 - p.u0}" height="${p.z1 - p.z0}" fill="${b.color || '#eee'}" stroke="#777" stroke-width="3" data-id="${b.elemId}"/>`;
        if (cat && cat.hang && mode !== 'doors') { const hh = Math.min(cat.hang, p.z0 - d.intZ0); if (hh > 0) g += `<rect x="${p.u0 + 20}" y="${-p.z0}" width="${p.u1 - p.u0 - 40}" height="${hh}" class="hang"/>`; }
        continue;
      }
      const c = b.color ? [b.color, '#777'] : (MAT[b.mat] || MAT.mpx);
      if (b.prism) {   // schräges Teil in der Wandebene als Polygon
        const pts = hull2(b.corners.map(q => [proj(s, key, q[0], q[1])[0], -q[2]]));
        g += `<polygon points="${pts.map(q => q.join(',')).join(' ')}" fill="${c[0]}" stroke="${c[1]}" stroke-width="3" data-id="${b.elemId}"/>`;
        continue;
      }
      g += `<rect x="${p.u0}" y="${-p.z1}" width="${p.u1 - p.u0}" height="${p.z1 - p.z0}" fill="${c[0]}" stroke="${c[1]}" stroke-width="3" data-id="${b.elemId}"/>`;
      if (b.profile) g += profileSVG(b.profile, p.u0, -p.z1, p.u1 - p.u0, p.z1 - p.z0);
    }
    for (const bl of sc.blocked) if (bl.view === key) g += `<rect x="${bl.u0}" y="${-d.avail}" width="${bl.u1 - bl.u0}" height="${d.avail}" fill="url(#hatch)" opacity=".55"/><text x="${(bl.u0 + bl.u1) / 2}" y="${-d.avail / 2}" text-anchor="middle" class="small" transform="rotate(-90 ${(bl.u0 + bl.u1) / 2} ${-d.avail / 2})">${bl.label}</text>`;
    const els = sc.elements.filter(e => e.view === key).sort((a, c) => a.u0 - c.u0);
    let prev = 0;
    // gewähltes Element: Plattendicken (Seiten) und lichte Breiten
    const selE = els.find(e => e.id === selId);
    const yEl = selE ? 280 : 150, yTot = selE ? 430 : 330;
    if (selE) {
      const sides = items.filter(it => it.b && it.b.elemId === selId && it.b.cut && /Seite|Mittelwand|Zwischenwand/.test(it.b.cut.name)).map(it => [it.p.u0, it.p.u1]).flat();
      g += dimChain([selE.u0, selE.u1, ...sides.filter(u => u >= selE.u0 - 1 && u <= selE.u1 + 1)], 'h', 130, 'Platten / innen', 0);
    }
    for (const e of els) {
      g += `<rect x="${e.u0}" y="${-d.avail}" width="${e.u1 - e.u0}" height="${d.avail}" class="hit${e.id === selId ? ' selected' : ''}" data-id="${e.id}"/>`;
      if (e.u1 - e.u0 > 250) g += `<text x="${(e.u0 + e.u1) / 2}" y="${-d.avail - 40}" text-anchor="middle" class="label">${esc(e.label)}</text>`;
      if (e.u0 - prev > 0.5) g += dimH(prev, e.u0, yEl, f1(e.u0 - prev), 'dim odim');
      g += dimH(e.u0, e.u1, yEl, f1(e.u1 - e.u0));
      prev = e.u1;
    }
    if (els.length && L - prev > 0.5) g += dimH(prev, L, yEl, f1(L - prev), 'dim odim');
    g += dimH(0, L, yTot, `${L}`);
    g += `<line x1="-200" y1="0" x2="${L + 200}" y2="0" class="floor"/>`;
    if (key === 'back') {
      // Höhen: Platten/innen (Sockel, Boden, lichte Höhe, Deckel, Zierleiste) → Korpus → Raum
      g += dimChain([0, -d.plinth, -(d.plinth + d.t), -(d.Htot - d.t), -d.Htot, -d.avail], 'v', -170, 'Platten / innen');
      g += dimChain([0, -d.plinth, -d.Htot, -d.avail], 'v', -330, 'Korpus');
      g += dimV(-490, 0, -H, `${H}`);
    }
    g += '</g>';
    out += g;
    off += L + gapW;
  }
  const W = off - gapW;
  return `<svg xmlns="${NS}" class="draw" data-vb="${-800} ${-H - 350} ${W + 1200} ${H + 950}">${DEFS}${out}</svg>`;
}

// ---------------- Draufsicht / Raumskizze ----------------
export function renderTop(s, sc, selId, cutZ) {
  const G = roomGeo(s), W = G.W, D = G.D, R = s.room, gp = +R.gap || 0;
  const t = 120;
  let g = `<rect x="0" y="0" width="${W}" height="${D}" class="floorplan"/>`;
  // Wände (mit Öffnungen)
  g += `<rect x="${-t}" y="${-t}" width="${W + 2 * t}" height="${t}" class="wallfill"/>`;
  g += `<rect x="${-t}" y="0" width="${t}" height="${G.door.y0}" class="wallfill"/><rect x="${-t}" y="${G.door.y1}" width="${t}" height="${D - G.door.y1 + t}" class="wallfill"/>`;
  g += `<rect x="${W}" y="0" width="${t}" height="${D + t}" class="wallfill"/>`;
  let x = 0;
  for (const w of [...G.windows].sort((a, b) => a.x0 - b.x0)) { g += `<rect x="${x}" y="${D}" width="${w.x0 - x}" height="${t}" class="wallfill"/><rect x="${w.x0}" y="${D + 30}" width="${w.width}" height="${t - 60}" class="window"/>`; x = w.x1; }
  g += `<rect x="${x}" y="${D}" width="${W - x}" height="${t}" class="wallfill"/>`;
  // Zimmertür
  const dd = G.door, ex = dd.cx + dd.r, ey = dd.cy;
  const ly = dd.cy + dd.dir * dd.r;
  g += `<line x1="0" y1="${dd.cy}" x2="${dd.r}" y2="${dd.cy}" class="roomdoor"/><path d="M${dd.r},${dd.cy} A${dd.r},${dd.r} 0 0 ${dd.dir > 0 ? 1 : 0} 0,${ly}" class="arc"/>`;
  g += `<text x="${dd.r / 2}" y="${(dd.y0 + dd.y1) / 2}" text-anchor="middle" class="small">Tür</text>`;
  // Schreibtische
  for (const k of G.desks) g += `<rect x="${k.x0}" y="${k.y0}" width="${k.width}" height="${k.depth}" class="desk"/><text x="${(k.x0 + k.x1) / 2}" y="${(k.y0 + k.y1) / 2}" text-anchor="middle" class="label">Schreibtisch ${k.width / 10}×${k.depth / 10}</text>`;
  // Schrankzone (Sicherheitsabstand)
  g += `<polyline points="${gp},${R.left - gp} ${gp},${gp} ${W - gp},${gp} ${W - gp},${R.right - gp}" class="zone"/>`;
  // Bauteile im Schnitt
  for (const b of sc.boxes.filter(b => !b.noRender && b.min[2] <= cutZ && b.max[2] >= cutZ)) {
    const c = b.color ? [b.color, '#777'] : (MAT[b.mat] || MAT.mpx);
    g += `<rect x="${b.min[0]}" y="${b.min[1]}" width="${b.max[0] - b.min[0]}" height="${b.max[1] - b.min[1]}" fill="${c[0]}" stroke="${c[1]}" stroke-width="3" data-id="${b.elemId}"/>`;
  }
  for (const dr of sc.doors) {
    if (dr.kind === 'top') continue;
    const [hx, hy] = dr.hinge;
    const fx = hx + dr.s[0] * dr.w, fy = hy + dr.s[1] * dr.w;
    const ox = hx + dr.n[0] * dr.w, oy = hy + dr.n[1] * dr.w;
    const cross = dr.s[0] * dr.n[1] - dr.s[1] * dr.n[0];
    g += `<rect x="${dr.min[0]}" y="${dr.min[1]}" width="${dr.max[0] - dr.min[0]}" height="${dr.max[1] - dr.min[1]}" fill="${dr.color}" stroke="#555" stroke-width="3" data-id="${dr.elemId}"/>`;
    g += `<path d="M${fx},${fy} A${dr.w},${dr.w} 0 0 ${cross > 0 ? 1 : 0} ${ox},${oy} L${hx},${hy}" class="arc"/>`;
  }
  for (const r of sc.bedOpenRects || []) {
    const el = sc.elements.find(e => e.id === r.id);
    g += `<rect x="${r.x0}" y="${r.y0}" width="${r.x1 - r.x0}" height="${r.y1 - r.y0}" class="bedopen" data-id="${r.id}"/><text x="${(r.x0 + r.x1) / 2}" y="${(r.y0 + r.y1) / 2}" text-anchor="middle" class="label">Klappbett ausgeklappt</text>`;
    g += `<text x="${(r.x0 + r.x1) / 2}" y="${(r.y0 + r.y1) / 2 + 90}" text-anchor="middle" class="small">${f1(el.bed.foW)} × ${f1(el.bed.foL)}</text>`;
  }
  // Auswahlflächen
  for (const e of sc.elements) {
    if (e.alias) continue;
    let r;
    if (e.view === 'back') r = [e.u0, gp, e.u1 - e.u0, e.D];
    else if (e.view === 'left') r = [gp, D - e.u1, e.D, e.u1 - e.u0];
    else r = [W - gp - e.D, e.u0, e.D, e.u1 - e.u0];
    g += `<rect x="${r[0]}" y="${r[1]}" width="${r[2]}" height="${r[3]}" class="hit${e.id === selId ? ' selected' : ''}" data-id="${e.id}"/>`;
  }
  // Maße
  g += dimH(0, W, -t - 120, `${W}`);
  g += dimV(-t - 200, D, 0, `${D}`);
  g += dimV(-t - 60, dd.y0, 0, `${f1(dd.y0)}`, 'dim odim') + dimV(-t - 60, dd.y1, dd.y0, `${R.door.width}`, 'dim odim') + dimV(-t - 60, D, dd.y1, `${f1(D - dd.y1)}`, 'dim odim');
  let lx = W;
  for (const w of [...G.windows].sort((a, b) => b.x1 - a.x1)) { g += dimH(w.x1, lx, D + t + 120, `${f1(lx - w.x1)}`, 'dim odim') + dimH(w.x0, w.x1, D + t + 120, `${w.width}`, 'dim odim'); lx = w.x0; }
  g += dimH(0, lx, D + t + 120, `${f1(lx)}`, 'dim odim');
  for (const k of G.desks) g += dimH(k.x0, k.x1, k.y0 - 60, `${k.width}`);
  const dims = [['back', s.runs.back.depth], ['left', s.runs.left.depth], ['right', s.runs.right.depth]];
  g += dimV(W / 2, gp + dims[0][1], gp, `${f1(dims[0][1])}`);
  g += dimH(gp, gp + dims[1][1], R.left - 200, `${f1(dims[1][1])}`);
  g += dimH(W - gp - dims[2][1], W - gp, R.right - 100, `${f1(dims[2][1])}`);
  return `<svg xmlns="${NS}" class="draw" data-vb="${-t - 500} ${-t - 400} ${W + 2 * t + 900} ${D + 2 * t + 800}">${DEFS}${g}</svg>`;
}

// ---------------- Bohrplan ----------------
export function renderDrill(s, dr) {
  const D = dr.D, H = dr.H, t = s.mat.t;
  let g = `<rect x="0" y="${-H}" width="${D}" height="${H}" class="panel"/>`;
  g += `<rect x="0" y="${-t}" width="${D}" height="${t}" class="joint"/><rect x="0" y="${-H}" width="${D}" height="${t}" class="joint"/>`;
  const gx = D - s.mat.grooveInset - s.mat.backT - 0.5;
  g += `<rect x="${gx}" y="${-H}" width="${s.mat.backT + 0.5}" height="${H}" class="groove"/>`;
  const r = s.pax.hole.d / 2 * 3;
  for (const x of dr.xs) for (const z of dr.zs) g += `<circle cx="${x}" cy="${-z}" r="${r}" class="hole"/>`;
  for (const p of dr.plates) {
    for (const z of [p.a, p.b]) g += `<circle cx="${dr.hingeX}" cy="${-z}" r="${r * 1.6}" class="${p.onGrid ? 'plateok' : 'plate'}"/>`;
    g += `<line x1="${dr.hingeX - 40}" y1="${-p.zc}" x2="${dr.hingeX + 120}" y2="${-p.zc}" class="cl"/><text x="${dr.hingeX + 130}" y="${-p.zc + 12}" class="small">${f1(p.zc)}</text>`;
  }
  g += dimH(0, D, 120, `${D}`);
  g += dimV(-120, 0, -H, `${f1(H)}`);
  if (dr.xs.length) {
    g += dimH(0, dr.xs[0], -H - 80, `${dr.xs[0]}`);
    g += dimH(0, dr.xs[1], -H - 200, `${dr.xs[1]}`);
    g += dimV(D + 120, 0, -dr.zs[0], `${f1(dr.zs[0])}`);
  }
  g += `<text x="${D / 2}" y="${-H - 300}" text-anchor="middle" class="label">Vorderkante ← links | Hinterkante (Nut) → rechts</text>`;
  return `<svg xmlns="${NS}" class="draw" data-vb="${-450} ${-H - 400} ${D + 800} ${H + 600}">${g}</svg>`;
}

// ---------------- Pan & Zoom ----------------
export function panZoom(svg, keep) {
  const base = svg.dataset.vb.split(' ').map(Number);
  let vb = keep && keep.vb ? keep.vb.slice() : base.slice();
  const apply = () => { svg.setAttribute('viewBox', vb.join(' ')); if (keep) keep.vb = vb; };
  apply();
  const pt = e => { const r = svg.getBoundingClientRect(); const sc = Math.max(vb[2] / r.width, vb[3] / r.height); const ox = (r.width * sc - vb[2]) / 2, oy = (r.height * sc - vb[3]) / 2; return [vb[0] - ox + (e.clientX - r.left) * sc, vb[1] - oy + (e.clientY - r.top) * sc, sc]; };
  svg.addEventListener('wheel', e => {
    e.preventDefault();
    const [x, y] = pt(e), k = e.deltaY > 0 ? 1.15 : 1 / 1.15;
    vb = [x - (x - vb[0]) * k, y - (y - vb[1]) * k, vb[2] * k, vb[3] * k]; apply();
  }, { passive: false });
  // Ziehen (1 Finger / Maus) und Pinch-Zoom (2 Finger)
  let drag = null, pinch = null, moved = false;
  const pts = new Map();
  const two = () => { const [a, b] = [...pts.values()]; return { d: Math.hypot(a.x - b.x, a.y - b.y), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 }; };
  const startDrag = p => { drag = { x: p.x, y: p.y, vb: vb.slice() }; };
  svg.addEventListener('pointerdown', e => {
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 1) { moved = false; startDrag({ x: e.clientX, y: e.clientY }); }
    if (pts.size === 2) {
      const t = two(), [mx, my] = pt({ clientX: t.cx, clientY: t.cy });
      pinch = { d: t.d, vb: vb.slice(), mx, my }; drag = null; moved = true;
      for (const id of pts.keys()) { try { svg.setPointerCapture(id); } catch (_) { /* ignore */ } }
    }
  });
  svg.addEventListener('pointermove', e => {
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && pts.size >= 2) {
      const t = two(); if (t.d < 5) return;
      const k = pinch.d / t.d, v = pinch.vb;
      vb = [pinch.mx - (pinch.mx - v[0]) * k, pinch.my - (pinch.my - v[1]) * k, v[2] * k, v[3] * k];
      // gleichzeitig mit den Fingern verschieben
      const r = svg.getBoundingClientRect(), sc = Math.max(vb[2] / r.width, vb[3] / r.height);
      const [mx2, my2] = pt({ clientX: t.cx, clientY: t.cy });
      vb[0] += pinch.mx - mx2; vb[1] += pinch.my - my2;
      apply(); return;
    }
    if (!drag) return;
    const r = svg.getBoundingClientRect(), sc = Math.max(vb[2] / r.width, vb[3] / r.height);
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!moved && Math.abs(dx) + Math.abs(dy) > 4) { moved = true; try { svg.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ } }
    if (moved) { vb = [drag.vb[0] - dx * sc, drag.vb[1] - dy * sc, vb[2], vb[3]]; apply(); }
  });
  const end = e => {
    pts.delete(e.pointerId);
    if (pts.size < 2) pinch = null;
    if (pts.size === 1) startDrag([...pts.values()][0]);
    if (pts.size === 0) { svg.dataset.dragged = moved ? '1' : ''; drag = null; }
  };
  svg.addEventListener('pointerup', end);
  svg.addEventListener('pointercancel', end);
  return { reset() { vb = base.slice(); apply(); } };
}
