// Schnittpläne: (1) zugeschnittene PAX-Fronten (Zierleiste, Wangen-Reststücke), (2) Multiplex-/Rückwandplatten
import { cutList } from './lists.js?v=54';

const r = v => Math.round(v);
const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;');

// ---------- Fronten ----------
// Jede PAX-Tür hat zwei Original-Längskanten. Jedes Bedarfsstück braucht eine Originalkante
// (Zierleiste: unten sichtbar, Wange: an der Fuge zur ganzen Tür). Stücke liegen in "Bahnen"
// entlang einer Längskante hintereinander; die zwei Bahnen einer Tür dürfen sich nicht überschneiden.
export function frontPlan(s, sc) {
  const P = s.pax, kerf = +s.cut.kerf || 4, L = sc.d.doorH;
  const pr = s.prices || {};
  const types = [
    { nom: 50, w: P.doorW[50], price: +pr.door50 || +pr.door || 0 },
    { nom: 25, w: P.doorW[25], price: +pr.door25 || +pr.door || 0 },
  ];
  const dem = (sc.frontDemands || []).map((x, i) => ({ ...x, i }));
  const tooLong = dem.filter(x => x.L > L + 0.5);
  const list = dem.filter(x => x.L <= L + 0.5).sort((a, b) => (b.w - a.w) || (b.L - a.L));
  const stocks = [];
  const fits = (st, side, x) => {
    const ln = st.lanes[side], other = st.lanes[1 - side];
    const nw = Math.max(ln.width, x.w);
    const wOk = nw + (other.width > 0 ? kerf : 0) + other.width <= st.w + 0.01;
    const lOk = ln.used + (ln.items.length ? kerf : 0) + x.L <= L + 0.01;
    return wOk && lOk ? L - (ln.used + (ln.items.length ? kerf : 0) + x.L) : null;
  };
  const put = (st, side, x) => {
    const ln = st.lanes[side];
    const at = ln.used + (ln.items.length ? kerf : 0);
    ln.items.push({ ...x, at }); ln.used = at + x.L; ln.width = Math.max(ln.width, x.w);
  };
  for (const x of list) {
    let best = null;
    for (const st of stocks) for (const side of [0, 1]) {
      const rest = fits(st, side, x);
      if (rest !== null && (!best || rest < best.rest)) best = { st, side, rest };
    }
    if (!best) {
      // schmalste passende Tür (25er, wenn das Stück hineinpasst)
      const cand = types.filter(t => t.w >= x.w - 0.01).sort((a, b) => a.price - b.price || a.w - b.w);
      if (!cand.length) continue;
      const t = cand[0];
      const st = { nom: t.nom, w: t.w, L, price: t.price, lanes: [{ width: 0, used: 0, items: [] }, { width: 0, used: 0, items: [] }] };
      stocks.push(st); best = { st, side: 0 };
    }
    put(best.st, best.side, x);
  }
  // 50er-Tür, deren Bahnen auch in eine 25er passen, auf 25er umstellen
  const t25 = types.find(t => t.nom === 25);
  for (const st of stocks) {
    const [a, b] = st.lanes;
    const need = a.width + b.width + (a.width > 0 && b.width > 0 ? kerf : 0);
    if (st.nom === 50 && need <= t25.w + 0.01 && t25.price <= st.price) { st.nom = 25; st.w = t25.w; st.price = t25.price; }
  }
  stocks.sort((p, q) => q.nom - p.nom);
  for (const st of stocks) {
    const used = st.lanes.reduce((a, l) => a + l.items.reduce((b, it) => b + it.w * it.L, 0), 0);
    st.util = used / (st.w * st.L);
  }
  return { stocks, tooLong, kerf, L };
}

export function renderFrontPlan(s, plan) {
  const scale = 0.32, gap = 46, L = plan.L;
  let y = 30, g = '';
  plan.stocks.forEach((st, i) => {
    const H = st.w * scale, Wd = L * scale;
    g += `<text x="0" y="${y - 8}" class="cp-t">Tür ${i + 1}: PAX ${st.nom} (${st.w} × ${L}) · Ausnutzung ${r(st.util * 100)} %</text>`;
    g += `<rect x="0" y="${y}" width="${Wd}" height="${H}" class="cp-stock"/>`;
    // Originalkanten (oben und unten = Längskanten der Tür)
    g += `<line x1="0" y1="${y}" x2="${Wd}" y2="${y}" class="cp-orig"/><line x1="0" y1="${y + H}" x2="${Wd}" y2="${y + H}" class="cp-orig"/>`;
    st.lanes.forEach((ln, side) => ln.items.forEach(it => {
      const x0 = it.at * scale, w = it.L * scale, h = it.w * scale;
      const yy = side === 0 ? y : y + H - h;
      g += `<rect x="${x0}" y="${yy}" width="${w}" height="${h}" class="cp-piece ${it.kind}"><title>${it.pn ? esc(it.pn) + ' · ' : ''}${esc(it.label)}: ${r(it.L)} × ${r(it.w)} mm</title></rect>`;
      if (w > 60) g += `<text x="${x0 + w / 2}" y="${yy + h / 2 + 4}" text-anchor="middle" class="cp-l">${it.pn ? `<tspan class="cp-pn">${esc(it.pn)}</tspan> ` : ''}${esc(it.label)} · ${r(it.L)}×${r(it.w)}</text>`;
    }));
    y += H + gap;
  });
  const Wt = L * scale;
  return `<svg xmlns="http://www.w3.org/2000/svg" class="cp" viewBox="-10 0 ${Wt + 20} ${y}" style="max-width:${Wt + 20}px">${g}</svg>`;
}

// ---------- Platten (MaxRects, Best Short Side Fit) ----------
function maxRects(W, H) {
  return { free: [{ x: 0, y: 0, w: W, h: H }], used: [] };
}
function mrInsert(bin, w, h, rot) {
  let best = null;
  for (const f of bin.free) {
    for (const [ww, hh, rr] of rot ? [[w, h, false], [h, w, true]] : [[w, h, false]]) {
      if (ww <= f.w + 1e-6 && hh <= f.h + 1e-6) {
        const ss = Math.min(f.w - ww, f.h - hh), ls = Math.max(f.w - ww, f.h - hh);
        if (!best || ss < best.ss || (ss === best.ss && ls < best.ls)) best = { x: f.x, y: f.y, w: ww, h: hh, rot: rr, ss, ls };
      }
    }
  }
  if (!best) return null;
  const n = { x: best.x, y: best.y, w: best.w, h: best.h };
  const out = [];
  for (const f of bin.free) {
    if (n.x >= f.x + f.w || n.x + n.w <= f.x || n.y >= f.y + f.h || n.y + n.h <= f.y) { out.push(f); continue; }
    if (n.x > f.x) out.push({ x: f.x, y: f.y, w: n.x - f.x, h: f.h });
    if (n.x + n.w < f.x + f.w) out.push({ x: n.x + n.w, y: f.y, w: f.x + f.w - n.x - n.w, h: f.h });
    if (n.y > f.y) out.push({ x: f.x, y: f.y, w: f.w, h: n.y - f.y });
    if (n.y + n.h < f.y + f.h) out.push({ x: f.x, y: n.y + n.h, w: f.w, h: f.y + f.h - n.y - n.h });
  }
  const rects = out.filter(f => f.w > 0.5 && f.h > 0.5), keep = [];
  for (let i = 0; i < rects.length; i++) {
    const a = rects[i];
    const inside = rects.some((b, j) => j !== i && a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h &&
      !(j > i && a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h));
    if (!inside) keep.push(a);
  }
  bin.free = keep;
  bin.used.push(n);
  return best;
}

export function sheetPlan(s, sc) {
  const C = s.cut, kerf = +C.kerf || 4, rot = C.rotate !== false;
  const cl = cutList(sc);
  const byT = {};
  for (const row of cl.rows) for (let q = 0; q < row.qty; q++) (byT[`${row.mat}|${row.t}`] = byT[`${row.mat}|${row.t}`] || []).push({ name: row.name, pn: row.pns[q] || '', w: row.L, h: row.W, notch: row.notch });
  const res = [];
  for (const key of Object.keys(byT).sort()) {
    const [mat, t] = key.split('|');
    const oak = /^Eiche massiv/.test(mat);
    const SW = +(oak ? C.oakW : C.sheetW), SH = +(oak ? C.oakH : C.sheetH);
    const parts = [], split = [];
    for (const p of byT[key]) {
      const fitsN = (a, b) => a <= SW && b <= SH;
      if (fitsN(p.w, p.h) || (rot && fitsN(p.h, p.w))) { parts.push(p); continue; }
      // zu groß: in gleich große Teile teilen (Stoß an Leiste/Mittelsteg)
      let bestN = null;
      for (const [a, b] of rot ? [[p.w, p.h], [p.h, p.w]] : [[p.w, p.h]]) {
        const na = Math.ceil(a / SW), nb = Math.ceil(b / SH);
        if (!bestN || na * nb < bestN.n) bestN = { n: na * nb, na, nb, a, b };
      }
      split.push({ name: p.name, pn: p.pn, w: p.w, h: p.h, n: bestN.n });
      for (let i = 0; i < bestN.na; i++) for (let j = 0; j < bestN.nb; j++) parts.push({ name: `${p.name} (geteilt ${i * bestN.nb + j + 1}/${bestN.n})`, pn: `${p.pn}${String.fromCharCode(97 + i * bestN.nb + j)}`, w: bestN.a / bestN.na, h: bestN.b / bestN.nb });
    }
    // mehrere Sortierungen probieren, beste nehmen (wenigste Platten, dann vollste vorletzte Platten)
    const orders = [
      (a, b) => Math.max(b.w, b.h) - Math.max(a.w, a.h) || b.w * b.h - a.w * a.h,
      (a, b) => b.w * b.h - a.w * a.h,
      (a, b) => Math.min(b.w, b.h) - Math.min(a.w, a.h) || Math.max(b.w, b.h) - Math.max(a.w, a.h),
      (a, b) => (b.w + b.h) - (a.w + a.h),
    ];
    const pack = (list, bestFit) => {
      const out = [];
      for (const p of list) {
        let placed = null;
        if (bestFit) {   // Platte mit dem engsten Platz wählen
          let bestS = null;
          for (const sh of out) { const trial = { free: sh.bin.free.map(f => ({ ...f })), used: [] }; const b = mrInsert(trial, p.w + kerf, p.h + kerf, rot); if (b && (!bestS || b.ss < bestS.b.ss)) bestS = { sh, b }; }
          if (bestS) { const b = mrInsert(bestS.sh.bin, p.w + kerf, p.h + kerf, rot); placed = { sh: bestS.sh, b }; }
        } else for (const sh of out) { const b = mrInsert(sh.bin, p.w + kerf, p.h + kerf, rot); if (b) { placed = { sh, b }; break; } }
        if (!placed) { const sh = { bin: maxRects(SW + kerf, SH + kerf), items: [] }; out.push(sh); placed = { sh, b: mrInsert(sh.bin, p.w + kerf, p.h + kerf, rot) }; }
        placed.sh.items.push({ ...p, x: placed.b.x, y: placed.b.y, rw: placed.b.w - kerf, rh: placed.b.h - kerf, rot: placed.b.rot });
      }
      return out;
    };
    let sheets = null, bestScore = null;
    for (const o of orders) for (const bf of [false, true]) {
      const res = pack([...parts].sort(o), bf);
      const last = res[res.length - 1].items.reduce((a, it) => a + it.w * it.h, 0);
      const score = res.length * 1e12 + last;   // weniger Platten, dann möglichst wenig auf der letzten
      if (bestScore === null || score < bestScore) { bestScore = score; sheets = res; }
    }
    for (const sh of sheets) sh.util = sh.items.reduce((a, it) => a + it.w * it.h - (it.notch ? it.notch.len * it.notch.w : 0), 0) / (SW * SH);
    res.push({ t: +t, mat, SW, SH, sheets, split });
  }
  return res;
}

const PALETTE = ['#e07b39', '#2f6fdf', '#7c3aed', '#16a34a', '#c9a227', '#db2777', '#0891b2', '#4b5563', '#a16207', '#0d9488', '#9333ea', '#dc2626'];
export function renderSheet(grp, sh, idx) {
  const sc = 0.22, W = grp.SW * sc, H = grp.SH * sc;
  const colorOf = name => PALETTE[[...name.split(':')[0]].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % PALETTE.length];
  let g = `<rect x="0" y="0" width="${W}" height="${H}" class="cp-sheet"/>`;
  for (const it of sh.items) {
    const x = it.x * sc, y = it.y * sc, w = it.rw * sc, h = it.rh * sc;
    g += `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${colorOf(it.name)}" class="cp-part"><title>${it.pn ? esc(it.pn) + ' · ' : ''}${esc(it.name)}: ${r(it.w)} × ${r(it.h)} mm${it.rot ? ' (gedreht)' : ''}</title></rect>`;
    if (it.notch) {   // Ausschnitt des L-Teils (Rest der Platte) schraffiert
      const nl = it.notch.len * sc, nw = it.notch.w * sc;
      const [nx, ny, nW, nH] = it.rot ? [x + w - nw, y, nw, nl] : [x, y + h - nw, nl, nw];
      g += `<rect x="${nx}" y="${ny}" width="${nW}" height="${nH}" fill="url(#cpn)" class="cp-notch"><title>Ausschnitt ${r(it.notch.len)}×${r(it.notch.w)}</title></rect>`;
    }
    // Teilenummer (groß) + Maße; schmale Teile hochkant beschriften
    const vert = h > w * 1.4, len = vert ? h : w, thin = vert ? w : h;
    const cx = x + w / 2, cy = y + h / 2, rot = vert ? ` transform="rotate(-90 ${cx} ${cy})"` : '';
    const dims = `${r(Math.max(it.w, it.h))}×${r(Math.min(it.w, it.h))}`;
    const fs = Math.max(5, Math.min(12, thin * 0.55, len / ((it.pn || '').length * 0.62 + 0.1)));
    if (it.pn && thin > 6) {
      const two = thin > fs * 2.3 && len > dims.length * fs * 0.5;
      g += `<text x="${cx}" y="${cy + (two ? -fs * 0.15 : fs * 0.35)}" text-anchor="middle" class="cp-pn" font-size="${fs}"${rot}>${esc(it.pn)}</text>`;
      if (two) g += `<text x="${cx}" y="${cy + fs * 0.95}" text-anchor="middle" class="cp-l2" font-size="${fs * 0.7}"${rot}>${dims}</text>`;
    } else if (w > 40 && h > 14) g += `<text x="${x + w / 2}" y="${y + h / 2 + 4}" text-anchor="middle" class="cp-l2">${dims}</text>`;
  }
  g = `<defs><pattern id="cpn" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="#fff"/><line x1="0" y1="0" x2="0" y2="6" stroke="#999" stroke-width="2"/></pattern></defs>` + g;
  // Teileleiste: alle Teile dieser Platte mit Nummer und Maß (auch schmale Leisten eindeutig)
  const legend = sh.items.filter(it => it.pn).sort((a, b) => a.pn.localeCompare(b.pn, 'de', { numeric: true }))
    .map(it => `<span><b>${esc(it.pn)}</b> ${r(Math.max(it.w, it.h))}×${r(Math.min(it.w, it.h))}</span>`).join('');
  return `<div class="cp-card"><div class="cp-h">Platte ${idx + 1} · ${esc(grp.mat)} ${grp.t} mm · ${grp.SW}×${grp.SH} · Ausnutzung ${r(sh.util * 100)} %</div><svg xmlns="http://www.w3.org/2000/svg" viewBox="-2 -2 ${W + 4} ${H + 4}" class="cp">${g}</svg>${legend ? `<div class="cp-legend">${legend}</div>` : ''}</div>`;
}
