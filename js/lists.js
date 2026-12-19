import { HINGES, MISC, DOOR_STYLES, defaultPrice } from './catalog.js?v=52';

const r = v => Math.round(v);

export const MATNAME = { mpx: 'Multiplex Birke', frame: 'Multiplex Birke', filler: 'Multiplex Birke', bedfront: 'Multiplex Birke', crown: 'Multiplex Birke', back: 'Rückwand (Multiplex/HDF)', oak: 'Eiche massiv (Leimholz)', oakback: 'Rückwand Eiche furniert' };
export function cutList(sc) {
  const map = new Map();
  for (const b of sc.boxes) {
    if (!b.cut || b.frontCut) continue;
    const ext = [0, 1, 2].map(i => b.max[i] - b.min[i]);
    // Stärke = Ausdehnung, die der Plattenstärke am nächsten liegt
    let ti = 0, best = Infinity;
    ext.forEach((e, i) => { const dd = Math.abs(e - b.cut.t); if (dd < best) { best = dd; ti = i; } });
    const rest = ext.filter((_, i) => i !== ti).sort((a, c) => c - a);
    const mat = MATNAME[b.mat] || 'Multiplex Birke';
    let L = r(rest[0]), W = r(rest[1]), name = b.cut.name, notch = null;
    if (b.cutDims) { L = r(b.cutDims.L); W = r(b.cutDims.W); }
    if (b.lshape) {   // L-Teil: Hauptteil + angeformte Ecke
      W = r(rest[1] + b.lshape.addW);
      notch = { len: r(L - b.lshape.earLen), w: r(b.lshape.addW) };
      name = `${name} – Ecke ${r(b.lshape.earLen)}×${r(b.lshape.addW)}, Ausschnitt ${notch.len}×${notch.w}`;
    }
    const key = `${name}|${L}|${W}|${b.cut.t}|${mat}`;
    const e = map.get(key);
    if (e) { e.qty++; if (b.pn) e.pns.push(b.pn); } else map.set(key, { name, L, W, t: b.cut.t, mat, qty: 1, notch, pns: b.pn ? [b.pn] : [] });
  }
  for (const r0 of map.values()) r0.pns.sort();
  const rows = [...map.values()].sort((a, b) => a.mat.localeCompare(b.mat) || b.t - a.t || a.name.localeCompare(b.name) || b.L - a.L);
  const area = {};
  for (const x of rows) { const k = `${x.mat} ${x.t} mm`; area[k] = (area[k] || 0) + (x.L * x.W - (x.notch ? x.notch.len * x.notch.w : 0)) * x.qty / 1e6; }
  return { rows, area };
}
export function priceKey(row) { return row.key || (row.art && row.art !== '–' && row.art !== '' ? `art:${row.art}` : `name:${row.name}`); }

// Aktion: x € je volle y € Einkaufswert der Aktionsartikel (PAX-Fronten, KOMPLEMENT)
export function promoCalc(rows, s, today = new Date()) {
  const pr = s.promo || {};
  if (!pr.on) return null;
  const eligible = rows.filter(r => r.promo && r.sum).reduce((a, r) => a + r.sum, 0);
  const per = +pr.per || 100, off = +pr.off || 10;
  const steps = Math.floor(eligible / per + 1e-9);
  const d = today.toISOString().slice(0, 10);
  return { eligible, discount: steps * off, toNext: (steps + 1) * per - eligible, nextOff: off, valid: (!pr.from || d >= pr.from) && (!pr.to || d <= pr.to), from: pr.from, to: pr.to, name: pr.name, per, off };
}

export function shopList(sc, s, fplan, splan) {
  // Gleiche Artikel zusammenfassen: nach Artikelnummer, sonst nach Produktname (Verwendung → Aufschlüsselung)
  const map = new Map();
  let mainDoors = 0, single = 0;
  const style = DOOR_STYLES[s.doorStyle] || DOOR_STYLES.forsand_w, sk = sc.d.sizeKey;
  const validArt = a => a && !['–', '-', 'nicht verfügbar'].includes(String(a).trim());
  const isDoorRow = b => b.door || /^Bettfront/.test(b.name) || (b.group === 'Fronten' && /Tür \d+×\d+/.test(b.name));
  const usageOf = b => {
    const n = b.name;
    if (/^Bettfront/.test(n)) return 'Bettfront';
    if (/Abschlusswange/.test(n)) return 'Abschlusswange';
    if (/für Zuschnitt/.test(n)) return 'Zuschnitt Zierleiste/Wange';
    if (/kürzen/.test(n)) return 'Aufsatzfront (gekürzt)';
    if (isDoorRow(b)) return 'Schranktür';
    const m = n.match(/\(([^)]*)\)\s*$/); return m ? m[1] : (b.group === 'KOMPLEMENT Inneneinrichtung' ? '' : '');
  };
  // Produkte ohne Artikelnummer, die mehrfach mit unterschiedlicher Verwendung vorkommen
  const SAME = [[/^Bodenträger Ø5 mm/, 'Bodenträger Ø5 mm']];
  const addRow = b => {
    let key, name = b.name, group = b.group, art = b.art, needHinge = null;
    const door = isDoorRow(b);
    if (door) {
      // Jede Türgröße gibt es als eigenen Artikel mit und ohne Scharniere: Schranktüren mit,
      // Bettfront, Abschlusswange, Zuschnitt und Aufsatz ohne. Unbekannte Artikelnummern trägt man in der Liste ein.
      needHinge = usageOf(b) === 'Schranktür';
      const m = name.match(/(\d+)×(\d+) cm/) || name.match(/(\d+)×(\d+)/);
      const size = m ? `${m[1]}x${m[2]}` : '?';
      const aKey = `${s.doorStyle}|${size}|${needHinge ? 'h' : 'b'}`;
      const own = ((s.prices || {}).arts || {})[aKey];
      art = own || (needHinge ? ((style.artHinge || {})[size] || '') : ((style.art || {})[size] || ''));
      name = m ? `${style.name} Tür ${m[1]}×${m[2]} cm ${needHinge ? 'mit Scharnieren' : 'ohne Scharniere'}` : name.replace(/^Bettfront: /, '');
      group = 'Fronten';
      const key0 = 'door:' + aKey;
      let e = map.get(key0);
      if (!e) { e = { ...b, name, group, art: art || '', artKey: aKey, artMissing: !art, size, qty: 0, uses: {}, door: true, needHinge }; map.set(key0, e); }
      e.qty += b.qty;
      if (b.cutDoor) e.cutDoor = (e.cutDoor || 0) + b.qty;
      const u = usageOf(b); if (u) e.uses[u] = (e.uses[u] || 0) + b.qty;
      return;
    }
    if (validArt(art)) {
      key = 'art:' + art;
    } else {
      const same = SAME.find(([re]) => re.test(name));
      if (same) { key = 'name:' + same[1]; name = same[1]; }
      else key = `${b.group}|${b.name}|${b.art}`;
    }
    const u = usageOf(b);
    let e = map.get(key);
    if (!e) { e = { ...b, name, group, art, qty: 0, uses: {} }; if (door) { e.door = true; e.needHinge = needHinge; } map.set(key, e); }
    e.qty += b.qty;
    if (b.cutDoor) e.cutDoor = (e.cutDoor || 0) + b.qty;
    if (u) e.uses[u] = (e.uses[u] || 0) + b.qty;
  };
  for (const b of sc.buy) {
    if (b.hinge) { if (b.main) mainDoors += b.qty; else single += b.qty; continue; }
    addRow(b);
  }
  // Türen für Zuschnitt (Zierleiste, Wangen-Reststücke) aus dem Schnittplan
  if (fplan) for (const nom of [50, 25]) {
    const n = fplan.stocks.filter(x => x.nom === nom).length;
    if (n) addRow({ group: 'Fronten', name: `${style.name} Tür ${nom}×${sk} cm – für Zuschnitt (Zierleiste/Wange, siehe Schnittplan)`, art: style.art[`${nom}x${sk}`] || '–', qty: n, door: true, cutDoor: true });
  }
  for (const e of map.values()) {
    const us = Object.entries(e.uses);
    if (us.length > 1 || (us.length === 1 && e.door)) e.note = 'davon ' + us.map(([k, q]) => `${q} × ${k}`).join(' · ');
    delete e.uses;
  }
  const H = HINGES[s.concept];
  const rows = [...map.values()];
  // Scharniere nur, wenn die Schranktüren nicht als Artikel „mit Scharnieren“ gekauft werden
  const hingeIncl = true;   // Schranktüren als Artikel „mit Scharnieren“
  if (mainDoors && !hingeIncl) rows.push({ group: 'Scharniere', name: H.name, art: H.art, qty: mainDoors, note: `1 Pack je Tür (${mainDoors * H.pack} Scharniere)` });
  if (single) {
    const packs = Math.ceil(single / 3);
    rows.push({ group: 'Scharniere', name: HINGES['195'].name + ' – für Aufsatzfronten', art: HINGES['195'].art, qty: packs, note: `${single} Scharniere benötigt` });
  }
  // Abdeckkappen für Lochreihen
  let holes = 0;
  for (const dr of sc.drill) if (dr.holes) holes += dr.zs ? dr.zs.length * 2 : 0;
  // Korpusverbinder & Wandbefestigung
  const corp = sc.drill.filter(x => x.holes).length / 2;
  rows.push({ group: 'Beschläge', name: 'Korpusverbinder / Konfirmat 7×50 (4 je Verbindung)', art: '', qty: Math.ceil(corp * 16 + 16) });
  rows.push({ group: 'Beschläge', name: 'Kippschutz / Wandwinkel + Dübel', art: '', qty: Math.ceil(corp * 2 + 4) });
  rows.push({ group: 'Beschläge', name: MISC.caps.name, art: MISC.caps.art, qty: Math.max(1, Math.ceil(holes / 100)) });
  // Platten aus dem Plattenschnittplan
  if (splan) for (const g of splan) rows.push({ group: 'Platten', name: `${g.mat} ${g.t} mm, ${g.SW}×${g.SH} mm`, art: '', qty: g.sheets.length, key: g.mat === 'Multiplex Birke' ? `sheet:${g.t}:${g.SW}x${g.SH}` : `sheet:${g.mat}:${g.t}:${g.SW}x${g.SH}` });
  // Preise
  const P = s.prices || {}, items = P.items || {};
  for (const row of rows) {
    const isDoor = row.door || (row.group === 'Fronten' && /Tür/.test(row.name)) || /^Bettfront/.test(row.name);
    if (isDoor) {
      const has = v => v !== undefined && v !== null && v !== '';
      const is25 = /^25x/.test(row.size || '') || / 25×/.test(row.name);
      const price = row.needHinge === false ? (is25 ? P.door25Bare : P.doorBare) : (is25 ? P.door25 : P.door);
      row.unit = has(price) ? +price : (is25 && row.needHinge !== false && has(P.door) ? +P.door : null);
      if (row.artMissing) row.note = (row.note ? row.note + ' · ' : '') + 'Art.-Nr. eintragen';
      if (row.unit === null) row.note = (row.note ? row.note + ' · ' : '') + 'Preis oben eintragen';
      row.fixed = true; row.promo = true;
    }
    else if (row.group === 'Scharniere') { row.unit = 0; row.note = (row.note ? row.note + ' · ' : '') + 'im Frontartikel „mit Scharnieren“ enthalten'; row.fixed = true; }
    else {
      const k = priceKey(row); row.pkey = k;
      if (items[k] !== undefined && items[k] !== '') { row.unit = +items[k]; row.note = (row.note ? row.note + ' · ' : '') + 'eigener Preis'; }
      else { const dp = defaultPrice(row); row.unit = dp ? dp.price : null; if (dp) { row.note = (row.note ? row.note + ' · ' : '') + dp.src; row.defaultPrice = true; } }
    }
    if (row.group === 'KOMPLEMENT Inneneinrichtung' || /^(KOMPLEMENT|PAX)\b/.test(row.name)) row.promo = true;
    row.sum = row.unit !== null && row.unit !== undefined ? row.unit * row.qty : null;
  }
  const order = ['Fronten', 'Scharniere', 'Platten', 'KOMPLEMENT Inneneinrichtung', 'Klappbett', 'Beschläge', 'Holz'];
  rows.sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group) || a.name.localeCompare(b.name));
  return rows;
}

// Bohrdaten je Seitenwand (alle Maße ab Unterkante Seitenwand bzw. Vorderkante)
export function drillData(sc, s) {
  const d = sc.d, h = s.pax.hole, t = s.mat.t;
  return sc.drill.map(dr => {
    const zs = [];
    if (dr.holes) for (let z = t + h.start; z <= dr.H - t - h.endMargin; z += h.pitch) zs.push(z);
    dr.zs = zs;
    const plates = dr.hinges.map(zAbs => {
      const zc = zAbs - dr.zBase;
      const a = zc - s.pax.plateHalf, b = zc + s.pax.plateHalf;
      const onGrid = dr.holes && zs.some(z => Math.abs(z - a) < 0.6) && zs.some(z => Math.abs(z - b) < 0.6);
      return { zc, a, b, onGrid };
    });
    return { ...dr, zs, plates, xs: dr.holes ? [h.front, dr.rear] : [], hingeX: h.front };
  });
}

export function toCSV(rows, cols) {
  const esc = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  return [cols.map(c => esc(c[1])).join(';'), ...rows.map(r0 => cols.map(c => esc(r0[c[0]])).join(';'))].join('\n');
}
