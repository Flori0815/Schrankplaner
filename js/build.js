// Geometrie: erzeugt aus dem Zustand eine Szene aus achsparallelen Bauteilen (mm).
// Weltkoordinaten: x entlang Hauptwand (0 = linke Wand), y von Hauptwand in den Raum, z Höhe.
import { liftEval, curve, liftSummary, optimizeLift, ropeClash, pos } from './bedphys.js?v=54';
import { INTERIOR, DOOR_STYLES, ROLLER_MOTORS } from './catalog.js?v=54';

export function styleProfile(s) {
  const st = DOOR_STYLES[s.doorStyle] || DOOR_STYLES.forsand_w;
  const p = s.doorProfile && s.doorProfile !== 'auto' ? s.doorProfile : st.profile;
  return { type: p || 'flat', frameW: st.frameW || 70 };
}

export const RUN_KEYS = ['left', 'back', 'right'];
export const RUN_NAMES = { left: 'Flanke links', back: 'Hauptwand', right: 'Flanke rechts' };

export function derive(s) {
  const P = s.pax, M = s.mat, c = s.concept;
  const doorH = P.doorH[c];
  // Sockel-/Podesthöhe für alle Korpusse (leer = aus PAX-Korpushöhe); Korpus und Türen wandern mit
  const plinthDef = Math.max(0, P.corpusH[c] - P.doorTopReveal - doorH - P.doorBottomGap);
  const plinth = s.plinthH !== undefined && s.plinthH !== null && s.plinthH !== '' ? Math.max(0, +s.plinthH) : plinthDef;   // Höhe Sockelrahmen
  const Htot = plinth + P.doorBottomGap + doorH + P.doorTopReveal;
  const doorTop = Htot - P.doorTopReveal;
  const doorBot = doorTop - doorH;
  const avail = s.room.height - s.room.ceilingGap;
  const Ht = avail - Htot;
  const topMode = Ht >= s.topBoxMin ? 'box' : Ht > 2 ? 'crown' : 'none';
  const t = M.t;
  const intZ0 = plinth + t;
  const intH = Htot - t - intZ0;
  const backInner = M.grooveInset + M.backT;
  return { Htot, doorH, doorTop, doorBot, plinth, avail, Ht, topMode, t, intZ0, intH, backInner, sizeKey: c };
}

export function rearRow(s, D) {
  const h = s.pax.hole;
  if (h.rear > 0) return h.rear;
  const bi = s.mat.grooveInset + s.mat.backT;
  return h.front + h.pitch * Math.max(1, Math.floor((D - bi - 2 * h.front) / h.pitch));
}

export function holeZs(s, d) {      // Lochpositionen relativ Innenboden-Oberkante
  const h = s.pax.hole, out = [];
  for (let z = h.start; z <= d.intH - h.endMargin; z += h.pitch) out.push(z);
  return out;
}

export function bedDims(s) {
  const b = s.bed, t = s.mat.t;
  const fiW = b.matW + 2 * b.clear, fiL = b.matL + 2 * b.clear;
  const foW = fiW + 2 * b.frameT, foL = fiL + 2 * b.frameT;
  const minOuter = foW + 2 * b.mechClear + 2 * t;
  if (b.cladding === 'none') return { fiW, fiL, foW, foL, innerW: minOuter - 2 * t, outerW: minOuter, minOuter, mechActual: b.mechClear, fronts: [] };
  // Fronten (PAX 50/25) liegen zwischen den Seiten mit Spalt sg – Schrankbreite folgt aus den Türen
  const sg = +b.sideGap || 5, W50 = s.pax.doorW[50], W25 = s.pax.doorW[25], j = 5;
  const needF = foW + 2 * b.mechClear - 2 * sg;
  let best = null;
  for (let n50 = 0; n50 <= 8; n50++) for (let n25 = 0; n25 <= 1; n25++) {
    const n = n50 + n25; if (!n) continue;
    const F = n50 * W50 + n25 * W25 + (n - 1) * j;
    if (F >= needF - 0.01 && (!best || F < best.F)) best = { F, n50, n25 };
  }
  const fronts = [...Array(best.n50).fill(50), ...Array(best.n25).fill(25)];
  const innerW = best.F + 2 * sg;
  return { fiW, fiL, foW, foL, innerW, outerW: innerW + 2 * t, minOuter, mechActual: (innerW - foW) / 2, fronts, frontW: best.F, sideGap: sg };
}

// Frontaufteilung im PAX-Raster: Randfuge e, Fuge zwischen Fronten 2e
export function frontLayout(s, u0, Wd, mode, n0) {
  const P = s.pax, e = (500 - P.doorW[50]) / 2;
  let ws;
  if (mode === 'pax') {
    const n50 = Math.max(0, Math.floor((Wd + 1) / 500));
    ws = Array(n50).fill(P.doorW[50]);
    if (Wd - n50 * 500 >= 249) ws.push(P.doorW[25]);
    if (!ws.length) ws = [Wd - 2 * e];
  } else {
    const n = n0 > 0 ? n0 : Math.max(1, Math.round(Wd / 500));
    ws = Array(n).fill((Wd - 2 * e - (n - 1) * 2 * e) / n);
  }
  const n = ws.length, sum = ws.reduce((a, b) => a + b, 0);
  const gap = n > 1 ? (Wd - 2 * e - sum) / (n - 1) : 0;
  const out = []; let x = u0 + (n > 1 ? e : (Wd - ws[0]) / 2);
  for (const w of ws) { out.push({ u0: x, u1: x + w, w }); x += w + gap; }
  return { fronts: out, gap, e };
}

// Mindesttiefe des Bettschranks: eingeklapptes Bett + Rückwand + Luft
// Mittelbalken unter einem 160er-Rost (IKEA SKORVA: 70 breit, 60 hoch, Länge 1390–2030)
export const SKORVA = { w: 70, h: 60, min: 1390, max: 2030 };
export function bedAirGap(b) { return b.rost === '1x160' && b.midBeam !== false ? Math.max(+b.airGap, SKORVA.h) : +b.airGap; }

export function bedMinDepth(s) {
  const b = s.bed;
  const inside = b.frontT + bedAirGap(b) + (+b.raise || 0) + b.rostH + b.matH;
  return Math.ceil((inside + s.mat.grooveInset + s.mat.backT + 10) / 5) * 5;
}

export function sectionWidth(s, sec) {
  const t = s.mat.t;
  switch (sec.type) {
    case 'pax': return s.pax.innerW[sec.size] + 2 * t;
    case 'custom': return sec.innerW + 2 * t;
    case 'filler': return sec.w;
    case 'bed': return bedDims(s).outerW;
  }
  return 0;
}

export function sectionLabel(s, sec) {
  switch (sec.type) {
    case 'pax': return `PAX ${sec.size}`;
    case 'custom': return `Sonder ${sec.innerW + 2 * s.mat.t}`;
    case 'filler': return `Passblende ${sec.w}`;
    case 'bed': return `Klappbett ${s.bed.matW / 10}×${s.bed.matL / 10}`;
  }
  return '?';
}

function runFrame(s, key) {
  const W = s.room.back;
  if (key === 'back') return { key, P0: [0, 0], eu: [1, 0], n: [0, 1] };
  if (key === 'left') return { key, P0: [0, s.room.left], eu: [0, -1], n: [1, 0] };
  return { key, P0: [W, 0], eu: [0, 1], n: [-1, 0] };
}
const toW = (fr, u, d) => [fr.P0[0] + fr.eu[0] * u + fr.n[0] * d, fr.P0[1] + fr.eu[1] * u + fr.n[1] * d];

// Eck-Ausdehnung entlang Hauptwand / Flanke
export function cornerExt(s, side) {
  const C = cornerCfg(s, side), type = C.type;
  const Db = s.runs.back.depth, Df = s.runs[side].depth;
  switch (type) {
    // L-Eck: Hauptwand-Schenkel wahlweise auf PAX-Standardbreite (innen wie PAX → IKEA-Böden passen ohne Sägen)
    case 'L': return { back: C.stdW > 0 ? C.stdW : Df + C.open, flank: Db + C.open };
    // Türöffnung des Blindecks beginnt frühestens an der Frontebene der Flanke (Korpus + Türstärke)
    case 'blindBack': case 'dock': return { back: Df + Math.max(C.filler, s.mat.doorT) + blindOpen(s, side), flank: Db + C.filler };
    case 'blindFlank': return { back: Df + C.filler, flank: Db + C.filler + blindOpen(s, side) };
    default: return { back: 0, flank: Db + C.filler };
  }
}

export const onDoorGrid = Wd => Wd >= 249 && Math.abs(Wd / 250 - Math.round(Wd / 250)) * 250 < 1.5;

// Eck-Einstellungen je Seite (Fallback auf gemeinsame Altwerte)
export function cornerCfg(s, side) {
  const c = s.corners, k = side === 'left' ? 'L' : 'R';
  const pick = key => (c[key + k] !== undefined && c[key + k] !== '' ? +c[key + k] : +c[key]);
  const items = Array.isArray(c['items' + k]) ? c['items' + k].filter(i => i && (i.type === 'shelf' || i.type === 'rod')).map(i => ({ type: i.type, z: +i.z })) : null;
  return { ...c, type: c[side], filler: pick('filler'), open: pick('open'), shelves: pick('shelves'), blindOpen: pick('blindOpen'), stdW: +(c['stdW' + k] || 0), adapt: c['adapt' + k] !== undefined ? !!c['adapt' + k] : false, items };
}

// Innenleben Eckkorpus: frei gesetzte Böden/Stangen (Höhe = Oberkante Boden bzw. Stangenachse über Boden)
// oder – ohne Liste – n Böden gleichmäßig verteilt
export function cornerItemList(C, zIn0, zIn1) {
  if (C.items && C.items.length) return C.items.slice().sort((a, b) => a.z - b.z);
  const n = Math.max(0, C.shelves | 0), out = [];
  for (let i = 1; i <= n; i++) out.push({ type: 'shelf', z: zIn0 + i * (zIn1 - zIn0) / (n + 1) });
  return out;
}

export const blindOpen = (s, side) => +(s.corners[side === 'left' ? 'blindOpenL' : 'blindOpenR'] ?? s.corners.blindOpen);

export function runRange(s, key) {
  const W = s.room.back;
  if (key === 'back') return [cornerExt(s, 'left').back, W - cornerExt(s, 'right').back];
  if (key === 'left') return [0, s.room.left - cornerExt(s, 'left').flank];
  return [cornerExt(s, 'right').flank, s.room.right];
}

// u-Koordinate "Abstand von der Ecke" für einen Lauf
function cornerU(s, runKey, side, dist) {
  if (runKey === 'back') return side === 'left' ? dist : s.room.back - dist;
  if (runKey === 'left') return s.room.left - dist;
  return dist;
}

// ---------- Inneneinrichtungs-Vorlagen ----------
export const PRESETS = {
  shirts: 'Hemden/Jacken (2 Stangen)',
  long: 'Lange Kleidung',
  drawers: 'Schubladen + Stange',
  shelves: 'Regalböden',
  shoes: 'Schuhe + Böden',
  empty: 'Leer',
};
export function presetItems(s, sec, preset) {
  const d = derive(s), h = s.pax.hole;
  const own = sec.type !== 'pax' || sec.material === 'oak';
  const N = z => Math.max(0, Math.round((z - h.start) / h.pitch));
  const top = d.intH;
  const shelf = own ? 'ownShelf' : 'shelf', rod = own ? 'ownRod' : 'rod';
  const it = (type, z) => ({ type, n: N(z), side: 'full' });
  switch (preset) {
    case 'shirts': return [it(shelf, top - 330), it(rod, top - 400), it(rod, top - 400 - 1050)];
    case 'long': return [it(shelf, top - 330), it(rod, top - 400), it(shelf, 60)];
    case 'drawers': return [it(own ? shelf : 'drawer', 32), it(own ? shelf : 'drawer', 224), it(own ? shelf : 'drawer', 416), it(shelf, 640), it(shelf, top - 330), it(rod, top - 400)];
    case 'shelves': { const out = []; const n = Math.max(2, Math.round(top / 350)); for (let i = 1; i < n; i++) out.push(it(shelf, i * top / n)); return out; }
    case 'shoes': return own ? [it(shelf, 200), it(shelf, 400), it(shelf, 700), it(shelf, 1100), it(shelf, 1500), it(shelf, top - 330)]
      : [it('shoePull', 32), it('shoePull', 256), it('pullout', 512), it('shelf', 800), it('shelf', 1150), it('shelf', 1500), it('shelf', top - 330)];
  }
  return [];
}

export function normalize(s) {
  if (s.bed.cladding === 'equal') s.bed.cladding = 'pax';
  if (!+s.bed.widthGrid) s.bed.widthGrid = 250;
  if (s.bed.depthMode === 'min') for (const k of RUN_KEYS) if (s.runs[k].sections.some(x => x.type === 'bed')) s.runs[k].depth = bedMinDepth(s);
  // Flankentiefe so reduzieren, dass der freie Teil der Hauptwand ins Türraster passt
  for (const side of ['left', 'right']) {
    const R = s.runs[side];
    if (!R.fitGrid || !['L', 'blindBack', 'blindFlank', 'dock'].includes(s.corners[side])) continue;
    const max = +R.maxDepth || 600;
    const stdW = +(s.corners['stdW' + (side === 'left' ? 'L' : 'R')] || 0);
    if (s.corners[side] === 'L' && stdW > 0) {
      // L-Eck mit Standardbreite: Flankentiefe = Schenkel − Öffnung (Frontenraster des Ecks)
      const open = +(s.corners['open' + (side === 'left' ? 'L' : 'R')] || s.corners.open || 525);
      R.depth = Math.round(Math.min(max, stdW - open) * 10) / 10;
      R.fitInfo = { mid: null, grid: 'L-Eck ' + stdW };
      continue;
    }
    R.depth = max;
    const [a, b] = runRange(zoneState(s), 'back');
    const gapSum = s.runs.back.sections.reduce((t, x) => t + Math.max(0, +x.gap || 0), 0);
    const mid = b - a - gapSum;                      // eingestellte Abstände zählen nicht zum Raster
    let dep = max - (Math.ceil(mid / 500 - 1e-6) * 500 - mid);
    if (dep < 300) dep = max - (Math.ceil(mid / 250 - 1e-6) * 250 - mid);
    R.depth = Math.round(dep * 10) / 10;
    R.fitInfo = { mid: mid + (max - R.depth), grid: (mid + max - R.depth) % 500 < 1 ? 500 : 250 };
  }
  // Sonderelement „füllt Rest“: Innenbreite aus dem freien Platz der Zeile
  for (const k of RUN_KEYS) {
    const secs = s.runs[k].sections, fills = secs.filter(x => x.type === 'custom' && x.fill);
    if (!fills.length) continue;
    const [a, b] = runRange(zoneState(s), k);
    const fixed = secs.filter(x => !(x.type === 'custom' && x.fill)).reduce((t, x) => t + sectionWidth(s, x), 0) + secs.reduce((t, x) => t + Math.max(0, +x.gap || 0), 0);
    const each = (b - a - fixed) / fills.length;
    for (const f of fills) f.innerW = Math.max(100, Math.floor((each - 2 * s.mat.t) * 2) / 2);
  }
  for (const k of RUN_KEYS) for (const sec of s.runs[k].sections) {
    if (sec.type === 'pax' || sec.type === 'custom') {
      if (!sec.material) sec.material = 'mpx';
      if (!sec.items) sec.items = presetItems(s, sec, sec.preset || 'empty');
      const d = derive(s), maxN = holeZs(s, d).length - 1;
      sec.items.forEach(i => {
        if (!i.id) i.id = Math.random().toString(36).slice(2, 9);
        if (!i.side) i.side = 'full';
        const hgt = (INTERIOR[i.type] || { h: 0 }).h;
        while (i.n > 0 && s.pax.hole.start + i.n * s.pax.hole.pitch + hgt > d.intH) i.n--;
        i.n = Math.max(0, Math.min(maxN, i.n));
      });
      delete sec.preset;
    }
  }
}

// ---------- Schrankzone (Raum minus Sicherheitsabstand) ----------
export function zoneState(s) {
  const g = +s.room.gap || 0;
  return { ...s, room: { ...s.room, back: s.room.back - 2 * g, left: s.room.left - 2 * g, right: s.room.right - 2 * g } };
}
// Weltpunkt -> Abwicklungskoordinate u der Wandansicht
export function wallU(s, view, x, y) {
  if (view === 'back') return x;
  if (view === 'left') return s.room.depth - y;
  if (view === 'right') return y;
  return s.room.back - x;
}
export const WALLS = ['left', 'back', 'right', 'front'];
export const WALL_NAMES = { left: 'Wand links (Tür)', back: 'Hauptwand', right: 'Wand rechts', front: 'Fensterwand' };
export const wallLen = (s, w) => (w === 'back' || w === 'front') ? s.room.back : s.room.depth;

// ---------- Teilenummern ----------
// Elementcode (H1, R1, EL …) + laufende Nummer je Element (H1-01 …). Wird bei jedem Aufbau aus der Planung
// berechnet (nicht gespeichert). Gleichnamige Teile eines Elements werden nach Lage unterschieden.
export function elemCode(el) {
  if (!el) return '?';
  if (el.id === 'corner_left') return 'EL';
  if (el.id === 'corner_right') return 'ER';
  if (el.id === 'endclad_left') return 'AL';
  if (el.id === 'endclad_right') return 'AR';
  const m = /^([HLR]\d+)\b/.exec(el.label || ''); return m ? m[1] : el.id;
}
const PART_ORDER = [/Seite/, /Boden(?!leiste)/, /Deckel/, /Rückwand/, /Riegel/, /Sockel|Bodenleiste/, /Passleiste|Blende/, /Einleger|Boden \(|Konstruktionsboden/, /Klappbett: Bodenplatte/, /Zarge/, /Doppler/];
function numberParts(s, sc) {
  const els = new Map(sc.elements.filter(e => !e.alias).map(e => [e.id, e]));
  const groups = new Map();
  for (const b of sc.boxes) {
    if (!b.cut || b.frontCut || b.earOf) continue;
    if (!groups.has(b.elemId)) groups.set(b.elemId, []);
    groups.get(b.elemId).push(b);
  }
  const short = (b) => {
    let x = b.cut.name.replace(/^[^:]*: /, '');
    if (b.part === 'cornerSideB') x = 'Seite am Hauptwand-Schenkel';
    if (b.part === 'cornerSideF') x = 'Seite am Flanken-Schenkel';
    return x;
  };
  const rank = n => { const i = PART_ORDER.findIndex(re => re.test(n)); return i < 0 ? 99 : i; };
  sc.parts = [];
  for (const [id, list] of groups) {
    const el = els.get(id), code = elemCode(el), view = el ? el.view : 'back';
    const info = b => {
      const c = [0, 1, 2].map(i => (b.min[i] + b.max[i]) / 2);
      return { b, u: wallU(s, (b.views && b.views[0]) || view, c[0], c[1]), z: c[2], d: view === 'back' ? c[1] : view === 'left' ? c[0] : s.room.back - c[0], n: short(b) };
    };
    const arr = list.map(info).sort((a, c) => rank(a.n) - rank(c.n) || a.n.localeCompare(c.n) || a.u - c.u || a.z - c.z || a.d - c.d);
    // Lagezusatz für gleichnamige Teile
    const byName = {};
    for (const a of arr) (byName[a.n] = byName[a.n] || []).push(a);
    for (const same of Object.values(byName)) {
      if (same.length < 2) continue;
      const span = k => Math.max(...same.map(a => a[k])) - Math.min(...same.map(a => a[k]));
      const k = span('u') > 40 ? 'u' : span('z') > 40 ? 'z' : span('d') > 40 ? 'd' : null;
      const words = { u: ['links', 'rechts'], z: ['unten', 'oben'], d: ['hinten', 'vorne'] };
      if (k && same.length === 2) { const [lo, hi] = [...same].sort((a, c) => a[k] - c[k]); lo.pos = words[k][0]; hi.pos = words[k][1]; }
      else [...same].sort((a, c) => (k ? a[k] - c[k] : 0)).forEach((a, i) => { a.pos = `${i + 1}/${same.length}${k === 'u' ? ' v. links' : k === 'z' ? ' v. unten' : ''}`; });
    }
    arr.forEach((a, i) => {
      a.b.pn = `${code}-${String(i + 1).padStart(2, '0')}`;
      a.b.pnName = a.n + (a.pos ? ` – ${a.pos}` : '');
      sc.parts.push({ pn: a.b.pn, code, elemId: id, elemLabel: el ? el.label : id, name: a.b.pnName, box: a.b });
    });
  }
  // dargestellte (geklappte) Bettteile erhalten die Nummer ihres Zuschnittteils
  const tw = new Map();
  for (const b of sc.boxes) if (b.pn && b.twin) tw.set(b.twin, b.pn);
  for (const b of sc.boxes) if (!b.pn && b.twin && tw.has(b.twin)) b.pn = tw.get(b.twin);
  // Fronten-Zuschnitte: Zierleisten Z1…, Wangen W1…
  let nz = 0, nw = 0;
  for (const f of sc.frontDemands || []) f.pn = f.kind === 'crown' ? `Z${++nz}` : `W${++nw}`;
}

export const SHELF58_CLEAR = 582;   // lichte Korpustiefe, ab der KOMPLEMENT-Böden 58 passen

const LIFT_CACHE = new Map();   // Seilanordnung: Optimierung nur bei geänderten Eingaben

export function buildScene(s) {
  const z = zoneState(s), g = +s.room.gap || 0;
  const sc = buildZone(z);
  const T = p => { p[0] += g; p[1] += g; };
  for (const b of sc.boxes) { T(b.min); T(b.max); if (b.corners) b.corners.forEach(T); }
  for (const gl of sc.ropeLines || []) { T(gl.a); T(gl.b); }
  for (const dr of sc.doors) { T(dr.min); T(dr.max); dr.hinge = [dr.hinge[0] + g, dr.hinge[1] + g]; }
  for (const bed of sc.beds) bed.frame = { ...bed.frame, P0: [bed.frame.P0[0] + g, bed.frame.P0[1] + g] };
  const conv = (view, u) => view === 'left' ? s.room.depth - z.room.left - g + u : u + g;
  for (const e of sc.elements) { e.u0 = conv(e.view, e.u0); e.u1 = conv(e.view, e.u1); }
  for (const bl of sc.blocked) { bl.u0 = conv(bl.view, bl.u0); bl.u1 = conv(bl.view, bl.u1); }
  sc.frontDemands = sc.frontDemands || [];
  endCladding(s, sc);
  crownStrips(s, sc);
  sweepCheck(sc);
  roomChecks(s, sc);
  numberParts(s, sc);
  return sc;
}

// Abschlusswangen: offene Seitenwand am freien Ende einer Flanke mit PAX-Fronten verkleiden
// (einzige Stelle mit Zuschnitt: vorn eine ganze Tür, hinten das Reststück)
function endCladding(s, sc) {
  const d = sc.d, M = s.mat, P = s.pax, g = +s.room.gap || 0, W = s.room.back;
  const style = DOOR_STYLES[s.doorStyle] || DOOR_STYLES.forsand_w;
  const prof = styleProfile(s);
  for (const side of ['left', 'right']) {
    const run = s.runs[side];
    if (!run.endCladding) continue;
    const carc = sc.boxes.filter(b => b.views.includes(side) && ['mpx', 'back', 'frame'].includes(b.mat) && !b.bedPart);
    if (!carc.length) continue;
    const yCarc = Math.max(...carc.map(b => b.max[1]));
    // gleiche Fuge wie zwischen zwei Türen: Wange ggf. mit Distanzstreifen absetzen
    const fronts = [...sc.doors.filter(f => f.view === side), ...sc.boxes.filter(f => f.mat === 'clad' && f.views.includes(side))].filter(f => f.max[1] <= yCarc + 0.1);
    const edge = fronts.length ? Math.max(...fronts.map(f => f.max[1])) : -Infinity;
    const joint = 5;                                   // Fuge wie zwischen zwei PAX-Türen
    const shim = Math.max(0, joint - (yCarc - edge));
    const yEnd = yCarc + shim;
    // Tiefe der Wange: vom Wandabstand bis zur Frontebene
    const endB = carc.filter(b => b.max[1] >= yCarc - M.t - 1);   // nur die Endseitenwand
    const front = side === 'left' ? Math.max(...endB.map(b => b.max[0])) : Math.min(...endB.map(b => b.min[0]));
    const Dc = (side === 'left' ? front - g : W - g - front) + M.doorT;
    const id = `endclad_${side}`, label = `Abschlusswange ${side === 'left' ? 'links (Tür)' : 'rechts (Bett)'}`;
    // Stücke von vorn: ganze 50er-Türen, Rest zugeschnitten
    const pieces = [];
    let rest = Dc;
    while (rest > P.doorW[50] + 5 + 40) { pieces.push({ w: P.doorW[50], full: true, nom: 50 }); rest -= P.doorW[50] + 5; }
    if (rest <= P.doorW[50] + 0.5) pieces.push({ w: rest, full: Math.abs(rest - P.doorW[50]) < 0.5, nom: rest <= P.doorW[25] ? 25 : 50 });
    else { pieces.push({ w: P.doorW[50], full: true, nom: 50 }); }
    let x = 0;   // Abstand von der Frontebene nach hinten
    for (const pc of pieces) {
      const xa = side === 'left' ? g + Dc - x - pc.w : W - g - Dc + x;
      add(sc, [xa, yEnd, d.doorBot], [xa + pc.w, yEnd + M.doorT, d.doorTop], { views: ['back', 'front', side], mat: 'endclad', color: style.color, profile: pc.full ? prof : null, elemId: id, frontCut: !pc.full });
      if (pc.full) sc.buy.push({ group: 'Fronten', name: `${style.name} Tür 50×${d.sizeKey} cm (Abschlusswange, ganz)`, art: style.art[`50x${d.sizeKey}`] || '–', qty: 1, door: true });
      else sc.frontDemands.push({ w: pc.w, L: d.doorH, label: `${label} (Zuschnitt)`, kind: 'wange' });
      x += pc.w + 5;
    }
    sc.endClad = sc.endClad || {};
    sc.endClad[side] = { yOuter: yEnd + M.doorT, Dc };
    if (shim > 0.05) {
      add(sc, [side === 'left' ? g : W - g - Dc + M.doorT, yCarc, d.doorBot], [side === 'left' ? g + Dc - M.doorT : W - g, yEnd, d.doorTop], { views: [side], mat: 'frame', elemId: id });
      sc.buy.push({ group: 'Beschläge', name: `Distanzstreifen ${shim.toFixed(1).replace('.', ',')} mm (z. B. Unterlegscheiben/Furnierstreifen) hinter ${label}`, art: '', qty: 4 });
    }
    const zoneEnd = (side === 'left' ? s.room.left : s.room.right) - g;
    if (yEnd + M.doorT > zoneEnd + 0.5) sc.warnings.push({ m: `${label}: ragt ${Math.round(yEnd + M.doorT - zoneEnd)} mm über die Schrankzone (Sicherheitsabstand)`, id });
    sc.elements.push({ id, kind: 'endclad', label, view: side, u0: side === 'left' ? s.room.depth - yEnd - M.doorT : yEnd, u1: side === 'left' ? s.room.depth - yEnd : yEnd + M.doorT, run: side, D: Dc, pieces: pieces.map(p => Math.round(p.w)), shim, joint: yEnd - edge });
    if (prof.type !== 'flat' && pieces.some(p => !p.full)) sc.warnings.push({ m: `${label}: Zuschnitt einer profilierten Tür (${style.name}) – das Profil wird angeschnitten`, id });
  }
}
function add(sc, min, max, o) { sc.boxes.push({ min, max, ...o }); }

// Zierleiste: je Wand eine durchlaufende Leiste in der Frontebene, aus PAX-Fronten geschnitten
// (Originalkante unten). In den Ecken stößt die Flankenleiste an die Leiste der Hauptwand.
function crownStrips(s, sc) {
  const d = sc.d; if (d.topMode !== 'crown') return;
  const M = s.mat, g = +s.room.gap || 0, W = s.room.back, T = M.doorT, Lmax = d.doorH;
  const style = DOOR_STYLES[s.doorStyle] || DOOR_STYLES.forsand_w;
  const Db = s.runs.back.depth, yB = g + Db;
  const carc = side => sc.boxes.filter(b => b.views.includes(side) && ['mpx', 'back', 'frame'].includes(b.mat) && !b.bedPart);
  const has = { left: carc('left').length > 0, right: carc('right').length > 0 };
  const xL = has.left ? g + s.runs.left.depth : g, xR = has.right ? W - g - s.runs.right.depth : W - g;
  const strips = [];
  // Hauptwand: von Flankenfront zu Flankenfront
  strips.push({ wall: 'back', a: xL, b: xR, mk: (u0, u1) => [[u0, yB, d.Htot], [u1, yB + T, d.avail]], views: ['back'], joints: frontJoints(sc, 'back', 'x') });
  for (const side of ['left', 'right']) {
    if (!has[side]) continue;
    const C = carc(side);
    const yEnd = sc.endClad && sc.endClad[side] ? sc.endClad[side].yOuter : Math.max(...C.map(b => b.max[1]));
    const x0 = side === 'left' ? xL : xR - T;
    strips.push({ wall: side, a: yB + T, b: yEnd, mk: (u0, u1) => [[x0, u0, d.Htot], [x0 + T, u1, d.avail]], views: [side], joints: frontJoints(sc, side, 'y') });
    // seitliches Rückstück über der Abschlusswange
    if (sc.endClad && sc.endClad[side]) {
      const ec = sc.endClad[side], yo = ec.yOuter;
      const xa = side === 'left' ? g : xR, xb = side === 'left' ? xL : W - g;
      sc.boxes.push({ min: [xa, yo - T, d.Htot], max: [xb, yo, d.avail], views: ['back', 'front', side], mat: 'crown', color: style.color, elemId: `crown_${side}`, frontCut: true });
      sc.frontDemands.push({ w: d.Ht, L: xb - xa, label: `Zierleiste ${side === 'left' ? 'links' : 'rechts'} seitlich`, kind: 'crown' });
    }
  }
  for (const st of strips) {
    const len = st.b - st.a; if (len < 1) continue;
    // Stöße möglichst auf Türfugen legen
    const cuts = [];
    let start = st.a;
    while (st.b - start > Lmax) {
      const cand = st.joints.filter(j => j > start + 100 && j <= start + Lmax);
      const j = cand.length ? Math.max(...cand) : start + Math.min(Lmax, (st.b - start) / Math.ceil((st.b - start) / Lmax));
      cuts.push(j); start = j;
    }
    const pts = [st.a, ...cuts, st.b];
    for (let i = 1; i < pts.length; i++) {
      const [mn, mx] = st.mk(pts[i - 1], pts[i]);
      sc.boxes.push({ min: mn, max: mx, views: st.views, mat: 'crown', color: style.color, elemId: `crown_${st.wall}`, frontCut: true });
      sc.frontDemands.push({ w: d.Ht, L: pts[i] - pts[i - 1], label: `Zierleiste ${st.wall === 'back' ? 'Hauptwand' : st.wall === 'left' ? 'links' : 'rechts'} ${i}/${pts.length - 1}`, kind: 'crown' });
    }
  }
}
// Fugenmitten zwischen benachbarten Fronten einer Wand (für Leistenstöße)
function frontJoints(sc, view, axis) {
  const k = axis === 'x' ? 0 : 1;
  const fr = [...sc.doors.filter(f => f.view === view && f.kind !== 'top'), ...sc.boxes.filter(b => (b.mat === 'clad' || b.mat === 'endclad') && b.views.includes(view))]
    .map(f => [f.min[k], f.max[k]]).sort((a, b) => a[0] - b[0]);
  const out = [];
  for (let i = 1; i < fr.length; i++) { const gp = fr[i][0] - fr[i - 1][1]; if (gp > 0 && gp < 12) out.push((fr[i][0] + fr[i - 1][1]) / 2); }
  return out;
}

// Schwenkweg des Klappbetts gegen alle festen Bauteile prüfen (Punkte der Bettteile, 0–90°)
function sweepCheck(sc) {
  for (const bed of sc.beds) {
    const fr = bed.frame;
    const lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
    const pts = [];
    for (const p of bed.parts) {
      const N = 4, NZ = 16;
      for (let i = 0; i <= N; i++) for (let j = 0; j <= 2; j++) for (let k = 0; k <= NZ; k++)
        pts.push([p.X0 + (p.X1 - p.X0) * i / N, p.Y0 + (p.Y1 - p.Y0) * j / 2, p.Z0 + (p.Z1 - p.Z0) * k / NZ, p]);
    }
    const W = [];
    for (let deg = 0; deg <= 90; deg += 5) {
      const a = deg * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a);
      for (const [X, Y, Z, p] of pts) {
        const dd = -Y * ca + Z * sa, zz = Y * sa + Z * ca;
        const u = bed.uc + X, dW = bed.dp + dd;
        const x = fr.P0[0] + fr.eu[0] * u + fr.n[0] * dW, y = fr.P0[1] + fr.eu[1] * u + fr.n[1] * dW;
        W.push([x, y, bed.hp + zz, p, deg]);
        lo[0] = Math.min(lo[0], x); lo[1] = Math.min(lo[1], y); hi[0] = Math.max(hi[0], x); hi[1] = Math.max(hi[1], y);
      }
    }
    const fixed = sc.boxes.filter(b => !b.bedPart && b.kind !== 'rod' && !b.stiff && b.max[0] > lo[0] && b.min[0] < hi[0] && b.max[1] > lo[1] && b.min[1] < hi[1]);
    const found = new Set();
    for (const [x, y, z, p, deg] of W) {
      if (z < -0.5) { found.add('Boden'); continue; }
      for (const b of fixed) {
        const e = 0.6;
        if (x > b.min[0] + e && x < b.max[0] - e && y > b.min[1] + e && y < b.max[1] - e && z > b.min[2] + e && z < b.max[2] - e) {
          found.add((b.cut && b.cut.name) || b.label || b.mat); break;
        }
      }
    }
    bed.sweepOk = !found.size;
    if (found.size) sc.warnings.push({ m: `Klappbett stößt beim Schwenken an: ${[...found].join(', ')}`, id: bed.id });
  }
}

// Raumgeometrie in Weltkoordinaten
export function roomGeo(s) {
  const R = s.room, D = R.depth, W = R.back;
  const dr = R.door, y0 = dr.pos + (dr.width - dr.leaf) / 2;
  const door = { y0: dr.pos, y1: dr.pos + dr.width, leafY0: y0, leafY1: y0 + dr.leaf, cx: 0, cy: dr.hinge === 'back' ? y0 : y0 + dr.leaf, r: dr.leaf, dir: dr.hinge === 'back' ? 1 : -1 };
  const desks = (R.desks || []).map(k => ({ ...k, x0: k.pos, x1: k.pos + k.width, y0: D - k.depth, y1: D }));
  const windows = (R.windows || []).map(w => ({ ...w, x0: w.pos, x1: w.pos + w.width }));
  return { W, D, door, desks, windows };
}
function rectHitsQuarter(r, c) {   // Rechteck vs. Viertelkreis (Türschwenk in +x, dir in y)
  const px = Math.max(r.x0, Math.min(c.cx, r.x1)), py = Math.max(r.y0, Math.min(c.cy, r.y1));
  const inQuad = r.x1 > c.cx && (c.dir > 0 ? r.y1 > c.cy : r.y0 < c.cy);
  return inQuad && Math.hypot(px - c.cx, py - c.cy) < c.r;
}
const overlap = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
function roomChecks(s, sc) {
  const G = roomGeo(s);
  const bedRects = sc.beds.map(bed => {
    const fr = bed.frame, el = sc.elements.find(e => e.id === bed.id);
    const p = (u, dd) => [fr.P0[0] + fr.eu[0] * u + fr.n[0] * dd, fr.P0[1] + fr.eu[1] * u + fr.n[1] * dd];
    const a = p(bed.uc - el.bed.foW / 2, bed.dp), c = p(bed.uc + el.bed.foW / 2, bed.dp + bed.foL);
    return { x0: Math.min(a[0], c[0]), x1: Math.max(a[0], c[0]), y0: Math.min(a[1], c[1]), y1: Math.max(a[1], c[1]), id: bed.id };
  });
  sc.bedOpenRects = bedRects;
  for (const k of G.desks) {
    if (rectHitsQuarter(k, G.door)) sc.warnings.push({ m: `Zimmertür schlägt an den Schreibtisch ${k.width / 10} cm` });
    for (const b of bedRects) if (overlap(k, b)) sc.warnings.push({ m: `Ausgeklapptes Bett überschneidet den Schreibtisch ${k.width / 10} cm`, id: b.id });
  }
  for (const b of bedRects) if (rectHitsQuarter(b, G.door)) sc.warnings.push({ m: 'Zimmertür schlägt an das ausgeklappte Bett', id: b.id });
  // Schränke im Türschwenk
  for (const bx of sc.boxes) {
    if (bx.noRender) continue;
    const r = { x0: bx.min[0], x1: bx.max[0], y0: bx.min[1], y1: bx.max[1] };
    if (bx.min[2] < s.room.door.height && rectHitsQuarter(r, G.door)) { sc.warnings.push({ m: 'Schrank ragt in den Schwenkbereich der Zimmertür', id: bx.elemId }); break; }
  }
}

function buildZone(s) {
  const d = derive(s), M = s.mat, P = s.pax, t = M.t;
  const style = DOOR_STYLES[s.doorStyle] || DOOR_STYLES.forsand_w;
  const sc = { d, boxes: [], doors: [], beds: [], elements: [], blocked: [], warnings: [], buy: [], drill: [], dims: {} };
  const W = s.room.back;
  const warn = (m, id) => sc.warnings.push({ m, id });

  const add = (min, max, o) => sc.boxes.push({ min, max, ...o });
  const boxR = (fr, u0, u1, z0, z1, d0, d1, o) => {
    const a = toW(fr, u0, d0), b = toW(fr, u1, d1);
    add([Math.min(a[0], b[0]), Math.min(a[1], b[1]), z0], [Math.max(a[0], b[0]), Math.max(a[1], b[1]), z1], { views: [fr.key], ...o });
  };
  const cut = (name, T) => ({ name, t: T });
  // schräg liegendes Teil in der Ebene u-z eines Laufs (Polygon mit 4 Ecken, Tiefe d0..d1)
  const prism = (fr, poly, d0, d1, o) => {
    const corners = [];
    for (const dd of [d0, d1]) for (const [u, z] of poly) { const w = toW(fr, u, dd); corners.push([w[0], w[1], z]); }
    const mn = [0, 1, 2].map(k => Math.min(...corners.map(c => c[k]))), mx = [0, 1, 2].map(k => Math.max(...corners.map(c => c[k])));
    add(mn, mx, { views: [fr.key], corners, prism: true, rotPlane: 'uz', bedView: fr.key, ...o });
  };
  // IKEA KOMPLEMENT Regalboden, der in eine Öffnung passt (Breite ≤ verfügbar, Tiefe ≤ verfügbar)
  // IKEA-Einlegeböden: avD = lichte Tiefe − 12. Ein 58er-Boden braucht 582 mm lichte Tiefe (Erfahrungswert
  // aus dem vorhandenen Schrank), dargestellt mit 570 mm Bodentiefe; 35er-Boden 320 mm.
  function ikeaShelf(avW, avD) {
    for (const dk of [58, 35]) {
      const dep = dk === 58 ? SHELF58_CLEAR - 12 : 320;
      if (dep > avD + 0.5) continue;
      for (const sz of [100, 75, 50]) { const w = P.innerW[sz] - 2; if (w <= avW + 0.5) return { sz, dk, w, dep, art: (INTERIOR.shelf.art[dk] || {})[sz] }; }
    }
    return null;
  }
  const buyShelf = (sh, n = 1) => sc.buy.push({ group: 'KOMPLEMENT Inneneinrichtung', name: `${INTERIOR.shelf.name} ${sh.sz}×${sh.dk} cm`, art: sh.art || '–', qty: n });

  // Tür hinzufügen (lokal im Lauf)
  function door(fr, elemId, du0, du1, z0, h, D, hinge, info) {
    const uh = hinge === 'L' ? du0 : du1;
    const w = du1 - du0;
    const s_ = hinge === 'L' ? fr.eu : [-fr.eu[0], -fr.eu[1]];
    const a = toW(fr, du0, D), b = toW(fr, du1, D + M.doorT);
    sc.doors.push({
      elemId, view: fr.key, hinge: toW(fr, uh, D), s: s_, n: fr.n, w, h, z0, t: M.doorT,
      min: [Math.min(a[0], b[0]), Math.min(a[1], b[1]), z0], max: [Math.max(a[0], b[0]), Math.max(a[1], b[1]), z0 + h],
      ...info,
    });
  }
  function hingeZs(doorTopAbs, h) {
    const n = h > 2000 ? 4 : h > 1200 ? 3 : 2, e = P.hingeEdge;
    const out = [];
    for (let i = 0; i < n; i++) out.push(doorTopAbs - e - i * (h - 2 * e) / (n - 1));
    return out;
  }

  // Sockelrahmen unter einem Korpus
  function frameUnder(fr, u0, Wd, D, elemId, views) {
    if (d.plinth <= 0) return;
    const ft = t, inset = M.frameInset, o = { mat: 'frame', elemId, views };
    boxR(fr, u0, u0 + Wd, 0, d.plinth, D - inset - ft, D - inset, { ...o, cut: cut('Sockelrahmen Front', ft) });
    boxR(fr, u0, u0 + Wd, 0, d.plinth, 0, ft, { ...o, cut: cut('Sockelrahmen hinten', ft) });
    const inner = D - inset - 2 * ft;
    const nCross = Math.max(2, Math.ceil(Wd / M.frameCross) + 1);
    for (let i = 0; i < nCross; i++) {
      const uc = u0 + i * (Wd - ft) / (nCross - 1);
      boxR(fr, uc, uc + ft, 0, d.plinth, ft, ft + inner, { ...o, cut: cut('Sockelrahmen Querriegel', ft) });
    }
  }

  // Korpuskasten (Seiten, Boden, Deckel zwischen den Seiten, Rückwand in Nut)
  function carcass(fr, u0, Wd, D, z0, H, elemId, label, opts = {}) {
    const o = opts.oak ? { mat: 'oak', elemId } : { mat: 'mpx', elemId };
    const g = M.grooveDepth, gi = M.grooveInset, bt = M.backT;
    boxR(fr, u0, u0 + t, z0, z0 + H, 0, D, { ...o, cut: cut(`${label}: Seite`, t), part: 'sideL' });
    boxR(fr, u0 + Wd - t, u0 + Wd, z0, z0 + H, 0, D, { ...o, cut: cut(`${label}: Seite`, t), part: 'sideR' });
    boxR(fr, u0 + t, u0 + Wd - t, z0, z0 + t, 0, D, { ...o, cut: cut(`${label}: Boden`, t) });
    boxR(fr, u0 + t, u0 + Wd - t, z0 + H - t, z0 + H, 0, D, { ...o, cut: cut(`${label}: Deckel`, t) });
    boxR(fr, u0 + t - g + 1, u0 + Wd - t + g - 1, z0 + t - g + 1, z0 + H - t + g - 1, gi, gi + bt, { mat: opts.oak ? 'oakback' : 'back', elemId, cut: cut(`${label}: Rückwand (in Nut)`, bt) });
    for (const zf of (opts.fixed || [])) boxR(fr, u0 + t, u0 + Wd - t, zf, zf + t, gi + bt, D, { ...o, cut: cut(`${label}: Konstruktionsboden`, t) });
    return { u0: u0 + t, u1: u0 + Wd - t, z0: z0 + t, z1: z0 + H - t, d0: gi + bt, d1: D };
  }

  // Eck-Innenleben prüfen: innerhalb des Korpus, Stange mit Platz zum Einhängen, keine Überschneidung
  function checkCornerItems(items, zI0, zI1, nm, id) {
    const nmT = i => i.type === 'rod' ? 'Stange' : 'Boden';
    for (const i of items) {
      if (i.z < zI0 + 20 || i.z > zI1 - (i.type === 'rod' ? 50 : 0)) warn(`${nm}: ${nmT(i)} bei ${Math.round(i.z)} mm liegt außerhalb des Innenraums (${Math.round(zI0)}–${Math.round(zI1)})`, id);
    }
    for (let k = 1; k < items.length; k++) {
      const lo = items[k - 1], hi = items[k], gap = hi.z - lo.z;
      if (lo.type === 'rod' && gap < 60) warn(`${nm}: über der Stange bei ${Math.round(lo.z)} mm nur ${Math.round(gap)} mm bis zum nächsten Teil – Bügel lassen sich nicht einhängen`, id);
      else if (gap < 40) warn(`${nm}: ${nmT(lo)} und ${nmT(hi)} liegen nur ${Math.round(gap)} mm auseinander`, id);
      if (hi.type === 'rod') { /* Hängelänge unter der Stange */ }
    }
    for (const i of items.filter(x => x.type === 'rod')) {
      const below = items.filter(x => x.z < i.z).pop(), room = i.z - (below ? below.z : zI0);
      if (room < 800) warn(`${nm}: unter der Stange bei ${Math.round(i.z)} mm nur ${Math.round(room)} mm Hängehöhe`, id);
    }
  }

  // Innenausstattung
  function interior(fr, sec, inner, D, elemId, widthKey) {
    const h = P.hole, depthKey = D >= 500 ? 58 : 35;
    // KOMPLEMENT 58 braucht die volle lichte Tiefe (Erfahrungswert 582)
    const clearD = D - inner.d0;
    if (depthKey === 58 && clearD < SHELF58_CLEAR - 0.5 && sec.items.some(i => INTERIOR[i.type] && !INTERIOR[i.type].own))
      warn(`${elemLabel(sec)}: lichte Tiefe ${Math.round(clearD)} mm – KOMPLEMENT 58 braucht ${SHELF58_CLEAR} mm (Korpus ${Math.round(SHELF58_CLEAR - clearD)} mm tiefer bauen)`, elemId);
    const spans = { full: [], left: [], right: [] };
    const hasDiv = sec.items.some(i => i.type === 'divider');
    for (const it of sec.items) {
      const cat = INTERIOR[it.type]; if (!cat) continue;
      const z = inner.z0 + h.start + it.n * h.pitch;
      let u0 = inner.u0, u1 = inner.u1;
      const mid = (u0 + u1) / 2;
      if (it.side === 'left' && hasDiv) u1 = mid - 9; if (it.side === 'right' && hasDiv) u0 = mid + 9;
      const o = { mat: 'item', color: cat.color, elemId, itemId: it.id, kind: it.type };
      const dIn = inner.d0 + 4, dOut = D - 12;
      if (it.type === 'divider') boxR(fr, mid - 9, mid + 9, z, z + cat.h, dIn, dOut, o);
      else if (it.type === 'hookRail' || it.type === 'mirror') boxR(fr, u0 + 2, u0 + 30, z, z + cat.h, dIn + 20, dOut - 20, o);
      else if (it.type === 'rod' || it.type === 'ownRod') boxR(fr, u0, u1, z + 8, z + 33, (dIn + dOut) / 2 - 12, (dIn + dOut) / 2 + 12, o);
      else if (it.type.startsWith('drawer')) { boxR(fr, u0 + 4, u1 - 4, z, z + cat.h - 6, dIn + 30, dOut - 18, o); boxR(fr, u0 + 2, u1 - 2, z, z + cat.h - 4, dOut - 18, dOut, { ...o, kind: 'front' }); }
      else if (it.type === 'fixShelf' || (it.type === 'ownShelf' && sec.material === 'oak')) boxR(fr, u0 + 1, u1 - 1, z, z + t, inner.d0 + 2, D - 10, { ...o, mat: sec.material === 'oak' ? 'oak' : 'mpx', color: null, cut: cut(`${elemLabel(sec)}: ${it.type === 'ownShelf' ? 'Einleger' : cat.short}`, t) });
      else if (it.type === 'ownShelf') {   // Einlegeboden von IKEA (nicht aus Platten geschnitten)
        const sh = ikeaShelf(u1 - u0 - 2, D - 10 - inner.d0 - 2);
        if (sh && sh.dk === 35 && D >= 500) warn(`${elemLabel(sec)}: lichte Tiefe ${Math.round(D - inner.d0)} mm – KOMPLEMENT-Boden 58 braucht ${SHELF58_CLEAR}, daher nur 35er-Boden`, elemId);
        if (sh) { const uc = (u0 + u1) / 2; boxR(fr, uc - sh.w / 2, uc + sh.w / 2, z, z + 16, inner.d0 + 2, inner.d0 + 2 + sh.dep, { ...o, color: INTERIOR.shelf.color }); buyShelf(sh); if (u1 - u0 - sh.w > 6) warn(`${elemLabel(sec)}: IKEA-Boden ${sh.sz} ist ${Math.round(u1 - u0 - sh.w)} mm schmaler als die Öffnung – Bodenträger frei setzen`, elemId); }
        else warn(`${elemLabel(sec)}: kein IKEA-Einlegeboden passt (Öffnung ${Math.round(u1 - u0)} mm)`, elemId);
      }
      else boxR(fr, u0 + 2, u1 - 2, z, z + cat.h, dIn, dOut, o);
      if (z + cat.h > inner.z1) warn(`${elemLabel(sec)}: ${cat.short} ragt über den Deckel`, elemId);
      const side = (it.type === 'divider' || it.type === 'hookRail' || it.type === 'mirror') ? null : (hasDiv ? it.side : 'full');
      if (side) spans[side].push([z, z + cat.h, cat.short]);
      // Einkauf
      if (!cat.own) {
        let art = cat.art[depthKey];
        if (art && typeof art === 'object') art = art[(it.side !== 'full' && hasDiv) ? 50 : widthKey];
        if (cat.onlyWidth && widthKey !== cat.onlyWidth) warn(`${cat.short} passt nur in 100er Korpus`, elemId);
        if (!art) warn(`${cat.short}: kein Artikel für ${widthKey}×${depthKey} – ggf. Eigenbau`, elemId);
        sc.buy.push({ group: 'KOMPLEMENT Inneneinrichtung', name: `${cat.name} ${cat.anyWidth ? '' : ((it.side !== 'full' && hasDiv) ? 50 : widthKey) + '×'}${depthKey} cm`, art: art || '–', qty: 1 });
      } else if (it.type === 'ownShelf' && sec.material === 'oak') sc.buy.push({ group: 'Beschläge', name: 'Bodenträger Ø5 mm (Eiche-Einleger)', art: '', qty: 4 });
      else if (it.type === 'ownRod') { sc.buy.push({ group: 'Beschläge', name: 'Kleiderstangenhalter (Paar) + Rohr Ø25', art: '', qty: 1 }); }
    }
    for (const k in spans) {
      const a = spans[k].sort((p, q) => p[0] - q[0]);
      for (let i = 1; i < a.length; i++) if (a[i][0] < a[i - 1][1] - 0.5) warn(`${elemLabel(sec)}: ${a[i - 1][2]} und ${a[i][2]} überschneiden sich`, elemId);
    }
  }

  const labels = {};
  const elemLabel = sec => labels[sec.id] || sec.id;

  // Bohrbild einer Seite registrieren
  function drillSide(elemId, label, side, D, zBase, H, hinges, holes) {
    sc.drill.push({ elemId, label, side, D, zBase, H, hinges, holes, groove: M.grooveInset, rear: rearRow(s, D) });
  }

  // Oberer Abschluss: Aufsatzkorpus oder Zierleiste
  function topPart(fr, u0, Wd, D, zTop, elemId, label, doorsLayout, view) {
    const Ht = d.avail - zTop;
    if (Ht <= 2) return;
    if (Ht >= s.topBoxMin) {
      carcass(fr, u0, Wd, D, zTop, Ht, elemId, `${label} Aufsatz`);
      if (doorsLayout) {
        const z0 = zTop - P.doorTopReveal + M.edgeGap, h = d.avail - P.doorTopReveal - z0;
        for (const dl of doorsLayout) {
          door(fr, elemId, dl.u0, dl.u1, z0, h, D, dl.hinge, { kind: 'top', color: style.color, label: `Aufsatzfront ${Math.round(dl.u1 - dl.u0)}×${Math.round(h)}` });
          sc.buy.push({ group: 'Fronten', name: s.topFront === 'cut' ? `PAX-Tür ${dl.nominal}×229 auf ${Math.round(h)} mm kürzen (${style.name})` : `Aufsatzfront Multiplex ${Math.round(dl.u1 - dl.u0)}×${Math.round(h)}`, art: s.topFront === 'cut' ? (style.art[`${dl.nominal}x229`] || '–') : '', qty: 1 });
          sc.buy.push({ group: 'Scharniere', name: 'KOMPLEMENT Scharnier einzeln (Aufsatz)', art: 'hinge-single', qty: 2, hinge: true });
        }
        const sides = { L: [], R: [] };
        for (const dl of doorsLayout) sides[dl.hinge].push(...hingeZs(z0 + h, h));
        drillSide(elemId, `${label} Aufsatz`, 'L', D, zTop, Ht, sides.L, false);
        drillSide(elemId, `${label} Aufsatz`, 'R', D, zTop, Ht, sides.R, false);
      }
    }   // Zierleiste: wird je Wand durchgehend in crownStrips() erzeugt
  }

  // ---------- Läufe ----------
  const frames = {};
  for (const key of RUN_KEYS) {
    const fr = frames[key] = runFrame(s, key);
    const run = s.runs[key], D = run.depth;
    const [ua, ub] = runRange(s, key);
    const len = ub - ua;
    const widths = run.sections.map(sec => sectionWidth(s, sec));
    const gaps = run.sections.map(sec => Math.max(0, +sec.gap || 0));   // Abstand vor dem Element
    const total = widths.reduce((a, b) => a + b, 0) + gaps.reduce((a, b) => a + b, 0);
    const free = len - total;
    sc.dims[key] = { ua, ub, len, total, free, startFill: 0, endFill: 0 };
    if (free < -0.5) warn(`${RUN_NAMES[key]}: ${Math.round(-free)} mm zu lang (verfügbar ${Math.round(len)} mm)`);
    let startFill = 0, endFill = 0;
    if (free > 0) {
      if (run.align === 'start') endFill = free; else if (run.align === 'end') startFill = free; else { startFill = free / 2; endFill = free / 2; }
      sc.dims[key].startFill = startFill; sc.dims[key].endFill = endFill;
    }
    if (free > 250) warn(`${RUN_NAMES[key]}: Rest ${Math.round(free)} mm – Korpus ergänzen?`);
    const fillers = [];
    let u = ua;
    if (startFill > 0.5) { if (run.autoFiller) fillers.push([u, u + startFill]); u += startFill; }
    run.sections.forEach((sec, i) => {
      u += gaps[i];
      const Wd = widths[i], u0 = u; u += Wd;
      const id = sec.id;
      const label = labels[id] = `${key === 'back' ? 'H' : key === 'left' ? 'L' : 'R'}${i + 1} ${sectionLabel(s, sec)}`;
      const el = { id, kind: sec.type, label, view: key, u0, u1: u0 + Wd, sec, run: key, D };
      sc.elements.push(el);
      if (!sc.dims[key].firstEl) sc.dims[key].firstEl = el;
      sc.dims[key].lastEl = el;
      el.frontKind = 'none';
      if (sec.type === 'filler') { fillers.push([u0, u0 + Wd, id]); return; }
      if (sec.type === 'bed') { el.frontKind = s.bed.cladding !== 'none' ? 'bed' : 'none'; buildBed(fr, sec, u0, Wd, D, el); return; }
      // Korpus
      frameUnder(fr, u0, Wd, D, id, [key]);
      const H = d.Htot - d.plinth;
      const inner = carcass(fr, u0, Wd, D, d.plinth, H, id, label, { oak: sec.material === 'oak' });
      el.inner = inner;
      interior(fr, sec, inner, D, id, sec.type === 'pax' ? sec.size : null);
      // Türen
      let layout = [];
      if (sec.doors) {
        let ws;
        if (sec.type === 'pax') ws = sec.size === 50 ? [50] : sec.size === 75 ? (sec.hinge === 'R' ? [25, 50] : [50, 25]) : [50, 50];
        else {
          // Sonderbreite: nur Original-Türen, wenn die Breite ins 25-cm-Raster passt – sonst offen
          ws = [];
          if (onDoorGrid(Wd)) {
            const n50 = Math.floor((Wd + 1) / 500);
            ws = Array(n50).fill(50);
            if (Wd - n50 * 500 >= 249) { if (sec.hinge === 'R') ws.unshift(25); else ws.push(25); }
          } else el.noDoorReason = `Außenbreite ${Math.round(Wd)} mm liegt nicht im Türraster (Vielfache von 250 mm)`;
        }
        const n = ws.length, e = (500 - P.doorW[50]) / 2;
        const real = ws.map(w => P.doorW[w]);
        const gap = n > 1 ? (Wd - 2 * e - real.reduce((a, b) => a + b, 0)) / (n - 1) : 0;
        let x = u0 + (n > 1 ? e : (Wd - real[0]) / 2);
        real.forEach((w, j) => {
          const hinge = n === 1 ? (sec.hinge || 'L') : (j % 2 === 0 ? 'L' : 'R');
          layout.push({ u0: x, u1: x + w, hinge, nominal: ws[j] });
          x += w + gap;
        });
        if (n && ((n > 1 && gap < 1) || real[0] > Wd - 2)) warn(`${label}: Türen zu breit für Korpus`, id);
        for (const dl of layout) {
          door(fr, id, dl.u0, dl.u1, d.doorBot, d.doorH, D, dl.hinge, { kind: 'pax', color: style.color, label: `${style.name} ${dl.nominal}×${d.sizeKey}` });
          sc.buy.push({ group: 'Fronten', name: `${style.name} Tür ${dl.nominal}×${d.sizeKey} cm`, art: style.art[`${dl.nominal}x${d.sizeKey}`] || 'nicht verfügbar', qty: 1 });
          sc.buy.push({ group: 'Scharniere', name: 'hinge', art: 'hinge-main', qty: 1, hinge: true, main: true });
        }
      }
      el.doorLayout = layout;
      el.frontKind = layout.length ? 'door' : 'none';
      const hs = { L: [], R: [] };
      for (const dl of layout) hs[dl.hinge].push(...hingeZs(d.doorTop, d.doorH));
      drillSide(id, label, 'L', D, d.plinth, H, hs.L, true);
      drillSide(id, label, 'R', D, d.plinth, H, hs.R, true);
      el.holes = true;
      topPart(fr, u0, Wd, D, d.Htot, id, label, sec.doors ? layout : null);
    });
    if (endFill > 0.5 && run.autoFiller) fillers.push([u, u + endFill]);
    // Passblenden
    for (const f of fillers) {
      const [f0, f1, fid] = f;
      const id = fid || `fill_${key}_${Math.round(f0)}`;
      if (!fid) sc.elements.push({ id, kind: 'autofill', label: `Passblende ${Math.round(f1 - f0)}`, view: key, u0: f0, u1: f1, run: key, D });
      boxR(fr, f0 + 0.5, f1 - 0.5, 0, d.Htot - P.doorTopReveal, D, D + M.t, { mat: 'filler', color: style.color, elemId: id, cut: cut('Passblende', t) });
      if (f1 - f0 > 60) boxR(fr, f0 + 0.5, f1 - 0.5, 0, d.Htot, D - 80, D, { mat: 'frame', elemId: id, cut: cut('Passblende Unterkonstruktion', t) });
      topPart(fr, f0, f1 - f0, D, d.Htot, id, 'Passblende', null);
    }
  }

  // ---------- Klappbett ----------
  function buildBed(fr, sec, u0, Wd, D, el) {
    const b = s.bed, bd = bedDims(s), id = sec.id;
    const gi = M.grooveInset, bt = M.backT, g = M.grooveDepth;
    const Hc = d.Htot;                                   // Bettschrank-OK wie alle Korpusse (folgt der Sockelhöhe)
    const c = +b.axisInset, rr = +b.rodD / 2;
    // Achshöhe über Boden: automatisch Unterkante Fronten, aber nie so tief, dass das offene Bett den Boden berührt
    const za = b.axisAuto ? Math.max(d.doorBot, c + (b.cladding !== 'none' ? M.doorT : 0) + 10) : +b.pivotH;
    const da = D - c;                                    // Achse hinter Korpusvorderkante
    const railH = 60;
    // Bettschrank: Seiten bis zum Boden, kein Unterboden/Sockelrahmen (Schwenkbereich frei)
    const o = { mat: 'mpx', elemId: id };
    // Seiten neben den Fronten, bis zur Frontebene vorgezogen (Fronten schwenken zwischen den Seiten)
    // Seite zur Ecke / Seite am freien Ende getrennt steuerbar
    const cornerAtStart = fr.key === 'right' || (fr.key === 'back' && el.u0 < 1);
    const flushStart = cornerAtStart ? b.flushCorner : b.flushEnd, flushEnd = cornerAtStart ? b.flushEnd : b.flushCorner;
    const Dl = D + (b.cladding !== 'none' && flushStart !== false ? M.doorT : 0), Dr = D + (b.cladding !== 'none' && flushEnd !== false ? M.doorT : 0);
    boxR(fr, u0, u0 + t, 0, Hc, 0, Dl, { ...o, cut: cut('Bettschrank: Seite (bis Boden, Achsbohrung)', t), part: 'sideL' });
    boxR(fr, u0 + Wd - t, u0 + Wd, 0, Hc, 0, Dr, { ...o, cut: cut('Bettschrank: Seite (bis Boden, Achsbohrung)', t), part: 'sideR' });
    boxR(fr, u0 + t, u0 + Wd - t, Hc - t, Hc, 0, D, { ...o, cut: cut('Bettschrank: Deckel', t) });
    boxR(fr, u0 + t, u0 + Wd - t, 0, railH, gi + bt, gi + bt + t, { ...o, cut: cut('Bettschrank: Bodenleiste hinten', t) });
    boxR(fr, u0 + t - g + 1, u0 + Wd - t + g - 1, railH - g + 1, Hc - t + g - 1, gi, gi + bt, { mat: 'back', elemId: id, cut: cut('Bettschrank: Rückwand (in Nut)', bt) });
    // zurückgesetzte Sockelblende hinter dem Schwenkradius der Lagerböcke
    // (wird nach dem Aufbau der Bettteile hinter deren Schwenkradius gesetzt)
    const inner = { u0: u0 + t, u1: u0 + Wd - t, z0: railH, z1: Hc - t, d0: gi + bt, d1: D };
    // Aussteifung der Rückwand: je ein senkrechter und ein waagerechter Riegel innen auf der Rückwand
    // (mittig überblattet); Diagonalsteifigkeit kommt aus der Rückwand. Riegeldicke wird bei der
    // Bettschranktiefe nicht berücksichtigt (Matratze gibt nach).
    let stiffD = 0;
    if (b.backStiff !== false) {
      const sw = +b.stiffW || 100, sT = +b.stiffT || 18;
      const d0s = gi + bt, d1s = d0s + sT;
      const ua = inner.u0, ub = inner.u1, za0 = railH, zb = Hc - t;
      const Wi = ub - ua, Hi = zb - za0;
      // Lage des senkrechten Riegels: auf der Teilung der Rückwand (wie im Plattenplan), sonst mittig
      const Wb = Wd - 2 * t + 2 * g - 2, Hb = Hc - t - railH + 2 * g - 2;
      const SW = +s.cut.sheetW, SH = +s.cut.sheetH;
      const lng = Math.max(Wb, Hb), sht = Math.min(Wb, Hb), widthIsLong = Wb >= Hb;
      let best = null;
      for (const [a2, b2, longFirst] of [[lng, sht, true], [sht, lng, false]]) {
        const na = Math.ceil(a2 / SW), nb = Math.ceil(b2 / SH);
        if (!best || na * nb < best.n) { const nLong = longFirst ? na : nb, nShort = longFirst ? nb : na; best = { n: na * nb, nW: widthIsLong ? nLong : nShort, nH: widthIsLong ? nShort : nLong }; }
      }
      const vPos = best.nW > 1 ? [...Array(best.nW - 1)].map((_, k) => ua + (k + 1) * Wi / best.nW) : [ua + Wi / 2];
      const hPos = best.nH > 1 ? [...Array(best.nH - 1)].map((_, k) => za0 + (k + 1) * Hi / best.nH) : [za0 + Hi / 2];
      const o2 = { mat: 'mpx', elemId: id, stiff: true };
      for (const uj of vPos) boxR(fr, uj - sw / 2, uj + sw / 2, za0, zb, d0s, d1s, { ...o2, cut: cut('Bettschrank: Riegel senkrecht (Rückwand, überblattet)', sT) });
      for (const zj of hPos) boxR(fr, ua, ub, zj - sw / 2, zj + sw / 2, d0s, d1s, { ...o2, cut: cut('Bettschrank: Riegel waagerecht (Rückwand, überblattet)', sT) });
      stiffD = 0;   // Riegeldicke bewusst nicht berücksichtigt
    }
    el.inner = inner;
    // Stahlachse (fest in den Seitenwänden, Sacklöcher 12 mm)
    const rodL = Wd - 2 * t + 24;
    boxR(fr, u0 + t - 12, u0 + Wd - t + 12, za - rr, za + rr, da - rr, da + rr, { mat: 'steel', kind: 'rod', elemId: id });
    // Bett in Achskoordinaten: Y zur Wand (geschlossen) bzw. nach oben (offen), Z entlang Bett
    const clad = b.cladding !== 'none';
    const yc0 = -(c + (clad ? M.doorT : 0));             // Außenseite Front
    const yf1 = -c + b.frontT;                           // Innenseite Bodenplatte
    const yr = yf1 + bedAirGap(b) + (+b.raise || 0);     // UK Lattenrost (Platz für Mittelbalken)
    const ytop = yr + b.rostH + b.matH;                  // OK Matratze
    const Z0 = rr + 3;                                   // Rahmen beginnt frühestens über der Achse
    // Bettkasten im eingeklappten Zustand nach oben verschieben (Fußende bündig mit Frontoberkante)
    const Lf = bedDims(s).foL, zcTop = d.doorTop - za;
    const shiftMax = Math.max(0, inner.z1 - 10 - za - (Z0 + Lf));
    const shiftWant = b.shiftAuto !== false ? zcTop - (Z0 + Lf) : +b.frameShift || 0;
    const shift = Math.max(0, Math.min(shiftMax, shiftWant));
    if (b.shiftAuto === false && shiftWant > shiftMax + 0.5) warn(`Klappbett: Verschiebung auf ${Math.round(shiftMax)} mm begrenzt (Deckel)`, id);
    const ZS = Z0 + shift;
    const parts = [];
    const P_ = (X0, X1, Y0, Y1, Za, Zb, mat, cutName, T, extra = {}) => parts.push({ X0, X1, Y0, Y1, Z0: Za, Z1: Zb, mat, cut: cutName ? cut(cutName, T) : null, ...extra });
    const hw = bd.foW / 2, ft = b.frameT, zH = b.frameH + (+b.raise || 0), L = bd.foL;
    if (-c + rr + 8 > 0 || yf1 > -rr - 8) warn('Klappbett: Achse liegt zu nah an der Bodenplatte – Achsabstand vergrößern', id);
    P_(-hw, hw, -c, yf1, 0, ZS + L, 'bedfront', 'Klappbett: Bodenplatte', b.frontT);
    // Seitenzargen nach unten bis unter die Achse verlängert (Achse läuft durch die Zargen)
    const Zlow = -(rr + 35);
    P_(-hw, -hw + ft, yf1, yf1 + zH, Zlow, ZS + L, 'mpx', 'Klappbett: Seitenzarge (bis unter die Achse, Achsbohrung)', ft);
    P_(hw - ft, hw, yf1, yf1 + zH, Zlow, ZS + L, 'mpx', 'Klappbett: Seitenzarge (bis unter die Achse, Achsbohrung)', ft);
    P_(-hw + ft, hw - ft, yf1, yf1 + zH, ZS, ZS + ft, 'mpx', 'Klappbett: Kopfzarge', ft);
    P_(-hw + ft, hw - ft, yf1, yf1 + zH, ZS + L - ft, ZS + L, 'mpx', 'Klappbett: Fußzarge', ft);
    P_(-hw + ft, -hw + ft + 24, yf1, yr, ZS + ft, ZS + L - ft, 'frame', null);
    P_(hw - ft - 24, hw - ft, yf1, yr, ZS + ft, ZS + L - ft, 'frame', null);
    const iw = bd.fiW, x0 = -iw / 2;
    if (b.rost === '2x80') {
      P_(-20, 20, yf1, yr, ZS + ft, ZS + L - ft, 'frame', null);
      P_(x0 + 2, -2, yr, yr + b.rostH, ZS + ft + 2, ZS + L - ft - 2, 'rost', null);
      P_(2, -x0 - 2, yr, yr + b.rostH, ZS + ft + 2, ZS + L - ft - 2, 'rost', null);
    } else {
      P_(x0 + 2, -x0 - 2, yr, yr + b.rostH, ZS + ft + 2, ZS + L - ft - 2, 'rost', null);
      if (b.midBeam !== false) {   // SKORVA-Mittelbalken unter dem Rost, liegt auf Kopf- und Fußzarge
        const lenB = L - 2 * ft;
        P_(-SKORVA.w / 2, SKORVA.w / 2, yr - SKORVA.h, yr, ZS + ft, ZS + L - ft, 'steel', null);
        sc.buy.push({ group: 'Klappbett', name: `SKORVA Mittelbalken (IKEA), verstellbar ${SKORVA.min / 10}–${SKORVA.max / 10} cm, eingestellt ${Math.round(lenB)} mm`, art: '', qty: 1 });
        if (lenB < SKORVA.min || lenB > SKORVA.max) warn(`Klappbett: SKORVA passt nicht (${Math.round(lenB)} mm, möglich ${SKORVA.min}–${SKORVA.max})`, id);
        if (yr - yf1 < SKORVA.h - 0.5) warn('Klappbett: zu wenig Platz unter dem Lattenrost für den Mittelbalken', id);
      }
    }
    P_(x0 + b.clear, -x0 - b.clear, yr + b.rostH, ytop, ZS + ft + b.clear, ZS + L - ft - b.clear, 'mattress', null);
    // Lagerböcke an den Seitenzargen (Gleitlagerbuchse auf der Achse)
    const blkT = Math.max(12, Math.min(b.frameT, bd.mechActual - 4));   // aus Rahmenplatte (keine Extra-Plattenstärke)
    for (const sg of [-1, 1]) {
      const xa = sg < 0 ? -hw - blkT : hw, xb = sg < 0 ? -hw : hw + blkT;
      P_(xa, xb, yf1, yf1 + zH, Zlow, ZS + 250, 'mpx', 'Klappbett: Doppler außen an Zarge (Achsbohrung, Buchse Ø' + b.rodD + ')', blkT);
    }
    // Fronten: PAX-Türen in Originalhöhe, am Bett befestigt
    let cladVol = 0;
    if (clad) {
      const lay = { fronts: [] };
      let x = u0 + t + bd.sideGap;
      for (const nom of bd.fronts) { const w = P.doorW[nom]; lay.fronts.push({ u0: x, u1: x + w, w }); x += w + 5; }
      const zc0 = d.doorBot - za, zc1 = d.doorTop - za;
      for (const f of lay.fronts) {
        P_(f.u0 - uc(), f.u1 - uc(), yc0, -c, zc0, zc1, 'clad', null, 0, { color: style.color, profile: styleProfile(s) });
        cladVol += f.w * M.doorT * (zc1 - zc0) / 1e9;
        const nom = Math.abs(f.w - P.doorW[25]) < 2 ? 25 : 50;
        sc.buy.push({ group: 'Klappbett', name: `Bettfront: ${style.name} Tür ${nom}×${d.sizeKey} cm (Originalhöhe, fest auf Bodenplatte)`, art: style.art[`${nom}x${d.sizeKey}`] || '–', qty: 1 });
      }
      el.bedFronts = lay.fronts.map(f => f.w);
    }
    function uc() { return u0 + Wd / 2; }
    const ucv = uc();
    // zurückgesetzte Sockelblende zwischen den Zargen, hinter dem Schwenkradius aller Teile unter der Achse
    {
      let sbR = 0;
      for (const p of parts) if (p.Z0 < 0 && Math.max(Math.abs(p.X0), Math.abs(p.X1)) <= hw - ft + 1) for (const Y of [p.Y0, p.Y1]) for (const Z of [p.Z0, Math.min(0, p.Z1)]) sbR = Math.max(sbR, Math.hypot(Y, Z));
      for (const p of parts) if (p.Z0 < 0 && p.mat === 'clad') for (const Y of [p.Y0, p.Y1]) sbR = Math.max(sbR, Math.hypot(Y, p.Z0));
      sbR += 10;
      const sb1 = za - 15, dB = da - sbR;
      if (sb1 > 20 && dB - t > inner.d0 + 20) boxR(fr, ucv - hw + ft + 2, ucv + hw - ft - 2, 0, sb1, dB - t, dB, { mat: 'mpx', elemId: id, cut: cut('Bettschrank: Sockelblende zurückgesetzt (zwischen den Zargen)', t) });
    }
    const legY0 = -za, legY1 = yc0;
    // ---- Mechanik: Masse/Schwerpunkt, Seile auf Rolladenwelle mit Rohrmotor ----
    let mass = 0, my = 0, mz = 0;
    for (const p of parts) {
      const vol = (p.X1 - p.X0) * (p.Y1 - p.Y0) * (p.Z1 - p.Z0) / 1e9;
      const m = p.mat === 'mattress' ? +b.matKg : p.mat === 'rost' ? +b.rostKg : p.mat === 'steel' ? 4 : p.mat === 'clad' ? vol * 650 : p.mat === 'frame' ? vol * 500 : vol * M.density;
      mass += m; my += m * (p.Y0 + p.Y1) / 2; mz += m * (p.Z0 + p.Z1) / 2;
    }
    const phys = { mass, Yc: my / mass, Zc: mz / mass };
    // Schwenkradius des Bettkastens nach oben (wandseitige Teile)
    let maxR = 0;
    for (const p of parts) if (p.Y1 > 0) for (const Y of [p.Y0, p.Y1]) for (const Z of [p.Z0, p.Z1]) if (Y > 0) maxR = Math.max(maxR, Math.hypot(Y, Z));
    const lp = b.lift = b.lift || {};
    // Bettfront in Bettkoordinaten (Seil und Rolle dürfen nicht hineinschwenken)
    const cladP = parts.filter(p => p.mat === 'clad');
    const frontR = cladP.length ? { Y0: Math.min(...cladP.map(p => p.Y0)), Y1: Math.max(...cladP.map(p => p.Y1)), Z0: Math.min(...cladP.map(p => p.Z0)), Z1: Math.max(...cladP.map(p => p.Z1)) } : null;
    const eta = Math.max(0.5, Math.min(1, +lp.eta || 0.95)), etaB = Math.max(0.5, Math.min(1, +lp.etaB || 0.9));
    const mount = lp.mount === 'inside' ? 'inside' : 'above';
    const minRate = Math.max(0, +lp.minRate || 0);                  // Seilweg je Grad, auch geschlossen (Verriegeln)
    const ropeD = Math.max(3, +lp.ropeD || 6), safety = Math.max(1, +lp.safety || 1.25);
    const CUSTOM = { shaft: 'SW60', r: 30, Nm: Math.max(1, +lp.customNm || 50), rpm: Math.max(1, +lp.customRpm || 15), turns: Math.max(3, +lp.customTurns || 22), len: 545, custom: true };
    const MOT = { ...ROLLER_MOTORS, custom: CUSTOM };
    const models = Object.entries(ROLLER_MOTORS);
    // Wickelradius: für die Auslegung SW60 (bei Auswahl SW40 dessen Radius)
    const pick0 = lp.model && MOT[lp.model] ? MOT[lp.model] : ROLLER_MOTORS['3T45-30'];
    const rW = pick0.r + ropeD / 2;
    const maxTurns = pick0.turns - 2;
    // Lage der Welle: über dem Deckel (hinter der Zierleiste) oder innen direkt unter dem Deckel
    const needAbove = 2 * (pick0.r + ropeD) + 12;                   // Welle mit Seilwickel + Lagerkonsole
    const zS = mount === 'above' ? Hc + 6 + pick0.r + ropeD : inner.z1 - 6 - pick0.r - ropeD;
    const pTop = zS - za;
    // Umlenkpunkt: über dem Deckel immer eine Rolle (Deckelschlitz oder Seitenwand); innen läuft das Seil direkt
    // auf die Welle, wenn der Umlenkpunkt die Welle selbst ist
    const mOf = P => mount === 'above' ? 1 : (P[1] < pTop - 40 ? 1 : 0);
    // Anschlag am Bett: auf der Zarge oder auf einem Ausleger leicht über dem Bettkasten (eingeklappt nicht an die
    // Rückwand, beim Schwenken nicht an Deckel/Welle)
    const bOver = Math.max(0, +lp.bOver || 0);
    const bYmax = Math.max(yf1 + 20, Math.min(yf1 + zH - 10 + bOver, da - inner.d0 - 25));
    const reach = (mount === 'inside' ? zS - pick0.r - ropeD : inner.z1) - 15 - za;
    const lim = { bY: [yf1 + 10, bYmax], bZ: [Zlow + 20, ZS + L - 20], pD: [inner.d0 + 40 - da, c - 40], pZ: [50 - za, mount === 'above' ? inner.z1 - 20 - za : pTop] };
    const auto = lp.auto !== false;
    let v, optOk = true;
    if (auto) {
      const key = JSON.stringify([phys.mass, phys.Yc, phys.Zc, lim, eta, etaB, rW, maxTurns, mount, frontR, minRate, reach].map(x => JSON.stringify(x)));
      if (!LIFT_CACHE.has(key)) { if (LIFT_CACHE.size > 30) LIFT_CACHE.clear(); LIFT_CACHE.set(key, optimizeLift({ phys, lim, eta, etaB, r: rW, mOf, maxTurns, front: frontR, minRate, reach })); }
      const res = LIFT_CACHE.get(key); v = res.v; optOk = res.ok;
    } else {
      // Eingaben: Anschlag Bett über Bodenplatte / ab Achse, Umlenkpunkt hinter Vorderkante / über Boden
      v = { bY: yf1 + (+lp.bY || 100), bZ: +lp.bZ || 600, pD: c - (+lp.pD || 250), pZ: (+lp.pZ || 2200) - za };
    }
    const cl = (k, x) => Math.max(lim[k][0], Math.min(lim[k][1], x));
    v = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, cl(k, x)]));
    const lift = { B: [v.bY, v.bZ], P: [v.pD, v.pZ], eta, etaB, r: rW, m: mOf([v.pD, v.pZ]) };
    const th0 = Math.max(0, Math.min(90, +((s.view && s.view.bedAngle) || 0)));
    const crv = curve(phys, lift, 3), now = liftEval(phys, lift, th0), sum = liftSummary(phys, lift);
    const clash = ropeClash(lift, frontR);
    const zTopZ = yf1 + zH;
    if (v.bY > zTopZ - 5) for (const sg of [-1, 1]) {
      const xa = sg < 0 ? -hw - 12 : hw + 2, xb = sg < 0 ? -hw - 2 : hw + 12;
      parts.push({ X0: xa, X1: xb, Y0: zTopZ - 60, Y1: v.bY + 15, Z0: v.bZ - 30, Z1: v.bZ + 30, mat: 'steel', cut: null, label: 'Seil-Ausleger (Flachstahl, an die Zarge geschraubt)' });
    }
    if (Math.hypot(v.bY, v.bZ) > reach) warn(`Klappbett: Seilanschlag schwenkt bis ${Math.round(za + Math.hypot(v.bY, v.bZ))} mm hoch – stößt an ${mount === 'inside' ? 'die Welle' : 'den Deckel'}`, id);
    // Motor: gewählt oder kleinster passender (Drehmoment mit Sicherheit, Endschalterbereich)
    const fits = ([, m]) => m.Nm >= sum.maxM * safety && sum.travel / (2 * Math.PI * (m.r + ropeD / 2)) <= m.turns - 2 && m.shaft === pick0.shaft;
    const autoModel = (models.filter(fits).sort((x, y) => x[1].Nm - y[1].Nm)[0] || [null])[0];
    const model = lp.model && MOT[lp.model] ? lp.model : autoModel;
    const mot = model ? MOT[model] : null;
    const time = mot ? sum.turns / mot.rpm * 60 : null;
    const xS = hw + Math.max(12, Math.min(b.frameT, bd.mechActual - 4)) + Math.max(4, (bd.mechActual - Math.max(12, Math.min(b.frameT, bd.mechActual - 4))) / 2);
    const disp = { over: Math.round(v.bY - zTopZ), bY: Math.round(v.bY - yf1), bZ: Math.round(v.bZ), pD: Math.round(c - v.pD), pZ: Math.round(v.pZ + za) };
    const shaftL = Wd - 2 * t - 10;
    el.bed = { ...(el.bed || {}), phys, curve: crv, now, angle: th0,
      lift: { ...lift, ...sum, mount, auto, optOk, disp, clash, xS, minRateReq: minRate, model, autoModel, mot, time, safety, maxTurns, needAbove, shaftL, zS },
      liftCtx: { phys, lim, eta, etaB, r: rW, mOf, maxTurns, front: frontR, minRate, reach } };
    if (sum.noHold) warn('Klappbett: Seil läuft beim Schwenken (fast) durch die Achse und kann das Bett nicht halten – Anschläge versetzen', id);
    else if (!mot) warn(`Klappbett: kein Rolladenmotor aus der Liste reicht – nötig ${Math.ceil(sum.maxM * safety)} Nm (inkl. Sicherheit ${safety}); stärkeren Motor als „eigener Motor“ eintragen`, id);
    else if (mot.Nm < sum.maxM * safety) warn(`Klappbett: ${model} hat ${mot.Nm} Nm, nötig ${Math.ceil(sum.maxM * safety)} Nm (inkl. Sicherheit ${safety})`, id);
    if (sum.turns > maxTurns) warn(`Klappbett: Seil braucht ${sum.turns.toFixed(1)} Wellenumdrehungen, Endschalterbereich ${pick0.turns} – Anschläge näher an die Achse`, id);
    if (clash) warn('Klappbett: Seil oder Umlenkrolle schwenkt in die Bettfront – Anschläge versetzen', id);
    if (minRate > 0 && sum.minRate < minRate - 0.05) warn(`Klappbett: Seilweg je Grad geschlossen nur ${sum.minRate.toFixed(1)} mm/°, gefordert ${minRate} mm/° – Bett lässt sich schlecht zuziehen/verriegeln`, id);
    if (auto && !optOk) warn('Klappbett: Optimierer findet keine Seillage, die alle Bedingungen erfüllt', id);
    if (mount === 'above' && d.Ht < needAbove) warn(`Klappbett: über dem Korpus nur ${Math.round(d.Ht)} mm frei, Rolladenwelle mit Konsole braucht ${Math.round(needAbove)} mm – Sockelhöhe um ${Math.ceil(needAbove - d.Ht)} mm verringern`, id);
    if (mount === 'inside') {
      const swingTop = za + Math.max(maxR, ZS + L);
      if (swingTop + 10 > zS - pick0.r - ropeD) warn(`Klappbett: Bett schwenkt bis ${Math.round(swingTop)} mm, Rolladenwelle beginnt bei ${Math.round(zS - pick0.r - ropeD)} mm – Welle über den Korpus legen oder Bett tiefer`, id);
    }
    sc.ropeLines = sc.ropeLines || [];
    {
      const th = th0 * Math.PI / 180, [dB, zB] = pos(lift.B[0], lift.B[1], th);
      for (const xx of [-xS, xS]) {
        const A = toW(fr, u0 + Wd / 2 + xx, da + dB), Bp = toW(fr, u0 + Wd / 2 + xx, da + v.pD);
        sc.ropeLines.push({ view: fr.key, elemId: id, a: [A[0], A[1], za + zB], b: [Bp[0], Bp[1], za + v.pZ] });
      }
    }
    // Rolladenwelle, Motor, Lager, Seilwickel, Umlenkrollen
    {
      const zP = za + v.pZ, dP = da + v.pD, rs = ropeD / 2;
      const ro = lbl => ({ mat: 'steel', elemId: id, label: lbl, stiff: true });
      const dS = Math.max(inner.d0 + 50, Math.min(D - 50, dP)), R = pick0.r;
      const uA = u0 + t + 5, uB = u0 + Wd - t - 5;
      boxR(fr, uA, uB, zS - R, zS + R, dS - R, dS + R, ro(`Rolladenwelle ${pick0.shaft}, Länge ${Math.round(shaftL)} mm`));
      const mL = mot ? mot.len : 500;
      boxR(fr, uA + 2, uA + 2 + mL, zS - R + 6, zS + R - 6, dS - R + 6, dS + R - 6, ro(`Rohrmotor ${model || '?'} (in der Welle)`));
      const kz0 = mount === 'above' ? Hc : zS - R - 4, kz1 = mount === 'above' ? zS + R + 4 : inner.z1;
      boxR(fr, uA - 4, uA + 6, kz0, kz1, dS - R - 15, dS + R + 15, ro('Motorlager (Konsole)'));
      boxR(fr, uB - 6, uB + 4, kz0, kz1, dS - R - 15, dS + R + 15, ro('Gegenlager (Kugellager/Walzenkapsel)'));
      const wrapW = Math.max(20, (sum.turns + 2) * ropeD * 1.1);
      for (const sg of [-1, 1]) {
        const uu = ucv + sg * xS;
        boxR(fr, uu - wrapW / 2, uu + wrapW / 2, zS - R - ropeD, zS + R + ropeD, dS - R - ropeD, dS + R + ropeD, ro(`Seilwickel (${sum.turns.toFixed(1)} U einlagig)`));
        if (lift.m) boxR(fr, uu - 12, uu + 12, zP - 25, zP + 25, dP - 25, dP + 25, ro(mount === 'above' && zP > inner.z1 - 60 ? 'Umlenkrolle im Deckelschlitz' : 'Umlenkrolle an der Seitenwand'));
        // Seil vom Umlenkpunkt zur Welle (tangential, hier senkrecht genähert)
        if (lift.m) boxR(fr, uu - rs, uu + rs, Math.min(zP, zS), Math.max(zP, zS), Math.min(dP, dS + R) - rs, Math.max(dP, dS + R) + rs, ro('Seil zur Welle'));
      }
    }
    sc.beds.push({ id, run: fr.key, frame: fr, uc: ucv, hp: za, dp: da, parts, rope: { B: lift.B, P: lift.P, xs: [-xS, xS] }, legs: [[-hw + 40, -hw + 80], [hw - 80, hw - 40]], legY0, legY1, legZ: ZS + L - 60, foL: ZS + L, label: el.label, rodR: rr });
    // Zuschnitt aus der eingeklappten Lage (unsichtbar), Darstellung im eingestellten Klappwinkel
    const th = Math.max(0, Math.min(90, +((s.view && s.view.bedAngle) || 0))) * Math.PI / 180, ct = Math.cos(th), st = Math.sin(th);
    for (const p of parts) {
      if (p.cut) boxR(fr, ucv + p.X0, ucv + p.X1, za + p.Z0, za + p.Z1, da - p.Y1, da - p.Y0, { mat: p.mat, elemId: id, cut: p.cut, bedPart: true, noRender: true, views: [], twin: p });
      const pts = [];
      for (const X of [p.X0, p.X1]) for (const Y of [p.Y0, p.Y1]) for (const Z of [p.Z0, p.Z1]) {
        const w = toW(fr, ucv + X, da - Y * ct + Z * st);
        pts.push([w[0], w[1], za + Y * st + Z * ct]);
      }
      const mn = [0, 1, 2].map(k => Math.min(...pts.map(q => q[k]))), mx = [0, 1, 2].map(k => Math.max(...pts.map(q => q[k])));
      add(mn, mx, { views: [fr.key], mat: p.mat, color: p.color, profile: th ? null : p.profile, elemId: id, bedPart: true, corners: pts, bedView: fr.key, label: p.cut ? p.cut.name : null, twin: p });
    }
    el.bed = el.bed || {};
    el.bed.overhang = zcTop - (ZS + L);
    el.bed.shift = shift; el.bed.shiftMax = shiftMax;
    if (clad && el.bed.overhang > 50) warn(`Klappbett: Front steht am Fußende ${Math.round(el.bed.overhang)} mm frei über den Bettkasten – nicht als Tritt belasten`, id);
    sc.buy.push({ group: 'Holz', name: `Auflageleiste 24×${Math.round(yr - yf1)} mm, Länge ${Math.round(L - 2 * ft)} mm`, art: '', qty: b.rost === '2x80' ? 3 : 2 });
    // Prüfungen
    const freeD = da - inner.d0 - stiffD;
    if (ytop + 10 > freeD) warn(`Klappbett: eingeklappt ${Math.round(ytop + c)} mm tief ab Vorderkante, nur ${Math.round(D - inner.d0)} mm frei`, id);
    if (za + ZS + L + 10 > inner.z1) warn(`Klappbett: Bett ${Math.round(za + ZS + L)} mm hoch, Schrank innen nur bis ${Math.round(inner.z1)} mm`, id);
    if (za + maxR + 3 > inner.z1) warn(`Klappbett: beim Schwenken steigt das Bett bis ${Math.round(za + maxR)} mm – stößt an den Deckel (${Math.round(inner.z1)})`, id);
    const floorGap = za + yc0;
    if (floorGap < 3) warn(`Klappbett: ausgeklappt nur ${Math.round(floorGap)} mm über dem Boden – Achse höher oder näher an die Vorderkante`, id);
    if (bd.mechActual < blkT + 3) warn('Klappbett: zu wenig seitlicher Platz für die Lagerböcke', id);
    // Gewicht
    const vol = parts.filter(p => p.cut).reduce((a, p) => a + (p.X1 - p.X0) * (p.Y1 - p.Y0) * (p.Z1 - p.Z0), 0) / 1e9;
    const nR = b.rost === '2x80' ? 2 : 1;
    const rodKg = Math.PI * rr * rr * rodL * 7.85e-6;
    const kg = vol * M.density + cladVol * 650 + b.matKg + nR * b.rostKg;
    el.bed = { ...el.bed, kg, rodKg, rodL, lieH: za + ytop, closedDepth: ytop + c, openReach: da + ZS + L, height: za + ZS + L, foW: bd.foW, foL: L, mech: bd.mechActual, axisZ: za, axisD: c, floorGap };
    sc.buy.push({ group: 'Klappbett', name: `Rundstahl blank (massiv) Ø${b.rodD} mm, Länge ${Math.round(rodL)} mm (Achse, je 12 mm in Sacklöchern der Seitenwände) – ca. ${rodKg.toFixed(1)} kg`, art: '', qty: 1 });
    sc.buy.push({ group: 'Klappbett', name: `Gleitlagerbuchse Ø${b.rodD} mm (Bronze/Kunststoff) für Lagerböcke`, art: '', qty: 2 });
    sc.buy.push({ group: 'Klappbett', name: `Stellring Ø${b.rodD} mm (seitliche Führung)`, art: '', qty: 2 });
    {
      const R = el.bed.lift;
      const bedRope = Math.ceil((R.Lmax + Math.abs(R.zS - za - R.P[1]) + 400) / 100) * 100;
      const brk = Math.ceil(R.maxT * 5 / 9.81 / 50) * 50;            // 5-fache Sicherheit
      if (R.model) sc.buy.push({ group: 'Klappbett', name: `Rolladenmotor ${R.model === 'custom' ? 'SW60 (eigene Angabe)' : R.model} (${R.mot.Nm} Nm, ${R.mot.shaft}, ${R.mot.rpm} U/min, Endschalter ${R.mot.turns} U) – nötig ${Math.ceil(R.maxM * R.safety)} Nm`, art: '', qty: 1 });
      sc.buy.push({ group: 'Klappbett', name: `Rolladenwelle ${R.mot ? R.mot.shaft : 'SW60'} Stahl, Länge ${Math.round(R.shaftL)} mm`, art: '', qty: 1 });
      sc.buy.push({ group: 'Klappbett', name: `Rolladen-Lagerset: Motorlager + Gegenlager (Kugellager/Walzenkapsel) ${R.mount === 'above' ? 'auf dem Deckel' : 'unter dem Deckel'}`, art: '', qty: 1 });
      sc.buy.push({ group: 'Klappbett', name: 'Wandschalter für Rolladen (Taster auf/ab)', art: '', qty: 1 });
      sc.buy.push({ group: 'Klappbett', name: `Seil Ø${R.mot ? 6 : 6} mm (Dyneema, Bruchlast ≥ ${brk} kg) – 2 × ${bedRope} mm, an der Welle mit Schelle/Bohrung befestigt`, art: '', qty: 1 });
      if (R.m) sc.buy.push({ group: 'Klappbett', name: 'Umlenkrolle kugelgelagert Ø ≥ 40 mm', art: '', qty: 2 * R.m });
      sc.buy.push({ group: 'Klappbett', name: R.disp.over > -5 ? `Seil-Ausleger Flachstahl 40×6, ${R.disp.over + 75} mm, an die Zarge geschraubt, mit Bohrung für Schäkel` : 'Seilanschlag am Bettrahmen: Ringöse M8 durch die Zarge mit Kausche', art: '', qty: 2 });
    }
    sc.buy.push({ group: 'Klappbett', name: b.rost === '2x80' ? `Lattenrost 80×${b.matL / 10} (H ≤ ${b.rostH} mm)` : `Lattenrost ${b.matW / 10}×${b.matL / 10} – IKEA LURÖY Federholzrahmen (H ≤ ${b.rostH} mm)`, art: '', qty: nR });
    sc.buy.push({ group: 'Klappbett', name: `Matratze ${b.matW / 10}×${b.matL / 10}, max. ${b.matH / 10} cm hoch`, art: '', qty: 1 });
    sc.buy.push({ group: 'Klappbett', name: `Fuß/Gleiter am Fußende, Höhe ${Math.max(0, Math.round(floorGap))} mm`, art: '', qty: 2 });
    sc.buy.push({ group: 'Klappbett', name: 'Matratzenhaltegurte (Paar)', art: '', qty: 1 });
    topPart(fr, u0, Wd, D, Hc, id, 'Bettschrank', null);
  }

  // ---------- Ecken ----------
  for (const side of ['left', 'right']) {
    const type = s.corners[side];
    const C = cornerCfg(s, side), Db = s.runs.back.depth, Df = s.runs[side].depth;
    const fk = side;            // Flanken-Lauf
    const ext = cornerExt(s, side);
    const id = `corner_${side}`;
    const nm = side === 'left' ? 'Ecke links' : 'Ecke rechts';
    if (type === 'L') {
      const a = ext.back, b = ext.flank;
      const X = p => side === 'left' ? p : W - p;
      const addPQ = (p0, p1, q0, q1, z0, z1, views, o) => add([Math.min(X(p0), X(p1)), q0, z0], [Math.max(X(p0), X(p1)), q1, z1], { views, elemId: id, ...o });
      const H = d.Htot - d.plinth, z0 = d.plinth, z1 = d.Htot;
      const g = M.grooveDepth, gi = M.grooveInset, bt = M.backT;
      const mpx = n => ({ mat: 'mpx', cut: cut(`${nm}: ${n}`, t) });
      // Sockelrahmen
      const fi = M.frameInset;
      addPQ(Df - fi, a, Db - fi - t, Db - fi, 0, d.plinth, ['back'], { mat: 'frame', cut: cut(`${nm}: Sockelrahmen Front`, t) });
      addPQ(Df - fi - t, Df - fi, Db - fi, b, 0, d.plinth, [fk], { mat: 'frame', cut: cut(`${nm}: Sockelrahmen Front`, t) });
      addPQ(0, a, 0, t, 0, d.plinth, ['back'], { mat: 'frame', cut: cut(`${nm}: Sockelrahmen hinten`, t) });
      addPQ(0, t, t, b, 0, d.plinth, [fk], { mat: 'frame', cut: cut(`${nm}: Sockelrahmen hinten`, t) });
      addPQ(a - t, a, t, Db - fi - t, 0, d.plinth, ['back'], { mat: 'frame', cut: cut(`${nm}: Sockelrahmen Querriegel`, t) });
      addPQ(t, Df - fi - t, b - t, b, 0, d.plinth, [fk], { mat: 'frame', cut: cut(`${nm}: Sockelrahmen Querriegel`, t) });
      // Korpus
      addPQ(a - t, a, 0, Db, z0, z1, ['back'], { ...mpx('Seite'), part: 'cornerSideB' });
      addPQ(0, Df, b - t, b, z0, z1, [fk], { ...mpx('Seite'), part: 'cornerSideF' });
      for (const [zz, n] of [[z0, 'Boden'], [z1 - t, 'Deckel']]) {
        addPQ(0, a - t, 0, Db, zz, zz + t, ['back', fk], mpx(`${n} Teil A`));
        addPQ(0, Df, Db, b - t, zz, zz + t, [fk], mpx(`${n} Teil B`));
      }
      addPQ(gi, a - t + g - 1, gi, gi + bt, z0 + t - g + 1, z1 - t + g - 1, ['back'], { mat: 'back', cut: cut(`${nm}: Rückwand A (in Nut)`, bt) });
      addPQ(gi, gi + bt, gi + bt, b - t + g - 1, z0 + t - g + 1, z1 - t + g - 1, [fk], { mat: 'back', cut: cut(`${nm}: Rückwand B (in Nut)`, bt) });
      const bi = gi + bt;
      const zI0 = z0 + t, zI1 = z1 - t;
      const cItems = cornerItemList(C, zI0, zI1);
      checkCornerItems(cItems, zI0, zI1, nm, id);
      for (const ci of cItems) {
        const zz = ci.z;
        if (ci.type === 'rod') {
          // Kleiderstange je Schenkel: A entlang der Hauptwand (über die Ecke), B im Flankenarm hinter dem Hängebereich von A
          const qA = (bi + Db) / 2, pB = (bi + Df) / 2, lenA = (a - t) - bi, qB0 = Db + 260, lenB = (b - t) - qB0;
          addPQ(bi, a - t, qA - 12, qA + 12, zz - 12, zz + 12, ['back', fk], { mat: 'item', color: INTERIOR.ownRod.color, kind: 'rod' });
          if (lenB > 250) addPQ(pB - 12, pB + 12, qB0, b - t, zz - 12, zz + 12, [fk], { mat: 'item', color: INTERIOR.ownRod.color, kind: 'rod' });
          sc.buy.push({ group: 'Beschläge', name: `Kleiderstange Eigenbau Rohr Ø25, ${Math.round(lenA)} mm + Stangenhalter (Paar) – ${nm}`, art: '', qty: 1 });
          if (lenB > 250) sc.buy.push({ group: 'Beschläge', name: `Kleiderstange Eigenbau Rohr Ø25, ${Math.round(lenB)} mm + Stangenhalter (Paar) – ${nm}, Flankenarm`, art: '', qty: 1 });
          continue;
        }
        // IKEA-Böden: einer im Arm entlang der Hauptwand, einer (gedreht) im Flankenarm
        const shA = ikeaShelf(a - t - bi, Db - 12 - bi);
        if (shA && shA.dk === 35 && Db >= 500 && ci === cItems.find(x => x.type === 'shelf')) warn(`${nm}: lichte Tiefe ${Math.round(Db - bi)} mm – KOMPLEMENT-Boden 58 braucht ${SHELF58_CLEAR}, daher nur 35er-Boden`, id);
        let qB0 = bi + 5;
        if (shA) { addPQ(bi, bi + shA.w, bi, bi + shA.dep, zz - 16, zz, ['back', fk], { mat: 'item', color: INTERIOR.shelf.color }); buyShelf(shA); qB0 = bi + shA.dep + 5; }
        const shB = ikeaShelf(b - t - qB0, Df - 12 - bi);
        if (shB) { addPQ(bi, bi + shB.dep, qB0, qB0 + shB.w, zz - 16, zz, [fk], { mat: 'item', color: INTERIOR.shelf.color }); buyShelf(shB); }
        sc.buy.push({ group: 'Beschläge', name: 'Bodenträger Ø5 mm (frei gebohrt, Eckkorpus)', art: '', qty: 8 });
      }
      // Türen
      const dw = P.doorW[50], e = (500 - dw) / 2;
      const mk = (hingeP, sDir, nDir, view, minP, maxP) => {
        sc.doors.push({ elemId: id, view, hinge: hingeP, s: sDir, n: nDir, w: dw, h: d.doorH, z0: d.doorBot, t: M.doorT, kind: 'pax', color: style.color, label: `${style.name} 50×${d.sizeKey}`, min: minP, max: maxP });
        sc.buy.push({ group: 'Fronten', name: `${style.name} Tür 50×${d.sizeKey} cm`, art: style.art[`50x${d.sizeKey}`] || '–', qty: 1 });
        sc.buy.push({ group: 'Scharniere', name: 'hinge', art: 'hinge-main', qty: 1, hinge: true, main: true });
      };
      const sgn = side === 'left' ? 1 : -1;
      const pa = a - e, pb = b - e;
      mk([X(pa), Db], [-sgn, 0], [0, 1], 'back', [Math.min(X(pa), X(pa - dw)), Db, d.doorBot], [Math.max(X(pa), X(pa - dw)), Db + M.doorT, d.doorBot + d.doorH]);
      mk([X(Df), pb], [0, -1], [sgn, 0], fk, [Math.min(X(Df), X(Df + M.doorT)), pb - dw, d.doorBot], [Math.max(X(Df), X(Df + M.doorT)), pb, d.doorBot + d.doorH]);
      sc.elements.push({ id, kind: 'cornerL', label: `${nm} (L-Eck)`, view: 'back', u0: side === 'left' ? 0 : W - a, u1: side === 'left' ? a : W, run: 'back', D: Db });
      sc.elements.push({ id, kind: 'cornerL', label: `${nm} (L-Eck)`, view: fk, u0: cornerU(s, fk, side, b), u1: cornerU(s, fk, side, 0), run: fk, D: Df, alias: true });
      sc.elements.forEach(el => { if (el.id === id && el.u0 > el.u1) [el.u0, el.u1] = [el.u1, el.u0]; });
      sc.blocked.push({ view: 'back', u0: Math.min(cornerU(s, 'back', side, 0), cornerU(s, 'back', side, Df)), u1: Math.max(cornerU(s, 'back', side, 0), cornerU(s, 'back', side, Df)), label: 'Eckbereich' });
      sc.blocked.push({ view: fk, u0: Math.min(cornerU(s, fk, side, 0), cornerU(s, fk, side, Db)), u1: Math.max(cornerU(s, fk, side, 0), cornerU(s, fk, side, Db)), label: 'Eckbereich' });
      const hz = hingeZs(d.doorTop, d.doorH);
      drillSide(id, `${nm} Seite Hauptwand`, side === 'left' ? 'R' : 'L', Db, d.plinth, H, hz, false);
      drillSide(id, `${nm} Seite Flanke`, side === 'left' ? 'L' : 'R', Df, d.plinth, H, hz, false);
      // Oberer Abschluss
      if (d.topMode === 'box') {
        const Ht = d.Ht;
        addPQ(a - t, a, 0, Db, d.Htot, d.avail, ['back'], mpx('Aufsatz Seite'));
        addPQ(0, Df, b - t, b, d.Htot, d.avail, [fk], mpx('Aufsatz Seite'));
        for (const zz of [d.Htot, d.avail - t]) { addPQ(0, a - t, 0, Db, zz, zz + t, ['back', fk], mpx('Aufsatz Boden/Deckel A')); addPQ(0, Df, Db, b - t, zz, zz + t, [fk], mpx('Aufsatz Boden/Deckel B')); }
        const tz0 = d.Htot - P.doorTopReveal + M.edgeGap, th = d.avail - P.doorTopReveal - tz0;
        sc.doors.push({ elemId: id, view: 'back', hinge: [X(pa), Db], s: [-sgn, 0], n: [0, 1], w: dw, h: th, z0: tz0, t: M.doorT, kind: 'top', color: style.color, label: 'Aufsatzfront', min: [Math.min(X(pa), X(pa - dw)), Db, tz0], max: [Math.max(X(pa), X(pa - dw)), Db + M.doorT, tz0 + th] });
        sc.doors.push({ elemId: id, view: fk, hinge: [X(Df), pb], s: [0, -1], n: [sgn, 0], w: dw, h: th, z0: tz0, t: M.doorT, kind: 'top', color: style.color, label: 'Aufsatzfront', min: [Math.min(X(Df), X(Df + M.doorT)), pb - dw, tz0], max: [Math.max(X(Df), X(Df + M.doorT)), pb, tz0 + th] });
        for (let k = 0; k < 2; k++) {
          sc.buy.push({ group: 'Fronten', name: `Aufsatzfront 495×${Math.round(th)} (${s.topFront === 'cut' ? 'PAX-Tür 50×229 kürzen' : 'Multiplex'})`, art: s.topFront === 'cut' ? (style.art['50x229'] || '') : '', qty: 1 });
          sc.buy.push({ group: 'Scharniere', name: 'KOMPLEMENT Scharnier einzeln (Aufsatz)', art: 'hinge-single', qty: 2, hinge: true });
        }
      }
    } else {
      // Blindecke / Stoß
      const passRun = type === 'blindFlank' ? fk : 'back';
      const otherRun = passRun === 'back' ? fk : 'back';
      const Dpass = s.runs[passRun].depth, Dother = s.runs[otherRun].depth;
      const frP = runFrame(s, passRun), frO = runFrame(s, otherRun);
      // Passleiste am anderen Lauf
      if (C.filler > M.doorT + 0.5) {
        const ua = cornerU(s, otherRun, side, Dpass + M.doorT), ub = cornerU(s, otherRun, side, Dpass + C.filler);
        boxR(frO, Math.min(ua, ub), Math.max(ua, ub), 0, d.Htot - P.doorTopReveal, Dother, Dother + t, { mat: 'filler', color: style.color, elemId: id, cut: cut('Eck-Passleiste', t) });
      }
      // Gehen die Fronten der anderen Zeile direkt an der Ecke auf? (Front der durchlaufenden Zeile steht doorT vor)
      {
        const atStart = otherRun === 'right' || (otherRun === 'back' && side === 'left');
        const dm = sc.dims[otherRun], gapC = atStart ? dm.startFill : dm.endFill, ce = atStart ? dm.firstEl : dm.lastEl;
        const kind = ce ? ce.frontKind : 'none';
        // Bettfront liegt zwischen den Seiten: Kante = Seitenstärke + Spalt, sonst PAX-Randfuge
        const reveal = kind === 'bed' ? t + (+s.bed.sideGap || 5) : (500 - P.doorW[50]) / 2;
        const clear = C.filler + gapC + reveal - M.doorT;
        const need = kind === 'bed' ? 3 : 10 + (+M.handle || 0);
        if (kind !== 'none' && clear < need) {
          const minF = Math.ceil(need + M.doorT - reveal - gapC);
          warn(`${nm}: ${kind === 'bed' ? 'Die Bettfront' : 'Die Tür'} von ${ce.label} direkt an der Ecke kann nicht öffnen – sie stößt an die ${M.doorT} mm vorstehende Front der ${RUN_NAMES[passRun]}. Eck-Passleiste mindestens ${minF} mm (jetzt ${C.filler}).`, ce.id);
        }
        sc.cornerClear = sc.cornerClear || {};
        sc.cornerClear[side] = { clear, need, kind };
      }
      const blk0 = cornerU(s, passRun, side, 0), blk1 = cornerU(s, passRun, side, Dother + C.filler);
      sc.blocked.push({ view: passRun, u0: Math.min(blk0, blk1), u1: Math.max(blk0, blk1), label: 'verdeckt' });
      { const o0 = cornerU(s, otherRun, side, 0), o1 = cornerU(s, otherRun, side, Dpass); sc.blocked.push({ view: otherRun, u0: Math.min(o0, o1), u1: Math.max(o0, o1), label: 'Eckbereich' }); }
      if (type === 'none') { sc.elements.push({ id, kind: 'cornerNone', label: `${nm} (Stoß)`, view: otherRun, u0: Math.min(cornerU(s, otherRun, side, 0), cornerU(s, otherRun, side, Dpass + C.filler)), u1: Math.max(cornerU(s, otherRun, side, 0), cornerU(s, otherRun, side, Dpass + C.filler)), run: otherRun, D: Dother }); continue; }
      const bOpen = blindOpen(s, side);
      const Wb = Dother + Math.max(C.filler, M.doorT) + bOpen;
      const c0 = cornerU(s, passRun, side, 0), c1 = cornerU(s, passRun, side, Wb);
      const u0 = Math.min(c0, c1);
      const outerIsU1 = c1 > c0;    // äußeres Ende (weg von Ecke)
      frameUnder(frP, u0, Wb, Dpass, id, [passRun]);
      const H = d.Htot - d.plinth;
      const inner = carcass(frP, u0, Wb, Dpass, d.plinth, H, id, `${nm} Blindeck`);
      // Option: Hauptwand-Korpus an die angestellte Flanke anpassen (Deckel/Boden mit Ecke, Wandseite tiefer)
      if (type === 'dock' && C.adapt && C.filler > 0.5) {
        const cornerPart = outerIsU1 ? 'sideL' : 'sideR';
        const sideB = sc.boxes.find(b => b.elemId === id && b.part === cornerPart);
        if (sideB) { sideB.max[1] += C.filler; sideB.cut = cut(`${nm} Blindeck: Seite zur Zimmerwand (tiefer, ${Dpass + C.filler})`, t); }
        const e0 = cornerU(s, passRun, side, t), e1 = cornerU(s, passRun, side, Dother);
        const ea = Math.min(e0, e1), eb = Math.max(e0, e1);
        // Ecke an Deckel/Boden angeformt: im Zuschnitt ein L-förmiges Teil
        for (const [z0e, nmP] of [[d.plinth, 'Boden'], [d.Htot - t, 'Deckel']]) {
          boxR(frP, ea, eb, z0e, z0e + t, Dpass, Dpass + C.filler, { mat: 'mpx', elemId: id, earOf: nmP });
          const main = sc.boxes.find(b => b.elemId === id && b.cut && b.cut.name === `${nm} Blindeck: ${nmP}`);
          if (main) { main.lshape = { addW: C.filler, earLen: eb - ea }; main.cut = cut(`${nm} Blindeck: ${nmP} (L-Form)`, t); }
        }
      }
      const cItems = cornerItemList(C, inner.z0, inner.z1);
      checkCornerItems(cItems, inner.z0, inner.z1, nm, id);
      for (const ci of cItems) {
        const zz = ci.z;
        if (ci.type === 'rod') {
          const dm = (inner.d0 + Dpass - 12) / 2;
          boxR(frP, inner.u0, inner.u1, zz - 12, zz + 12, dm - 12, dm + 12, { mat: 'item', color: INTERIOR.ownRod.color, elemId: id, kind: 'rod' });
          sc.buy.push({ group: 'Beschläge', name: `Kleiderstange Eigenbau Rohr Ø25, ${Math.round(inner.u1 - inner.u0)} mm + Stangenhalter (Paar) – ${nm}`, art: '', qty: 1 });
          continue;
        }
        const sh = ikeaShelf(inner.u1 - inner.u0 - 2, Dpass - 10 - inner.d0 - 2);
        if (sh && sh.dk === 35 && Dpass >= 500 && ci === cItems.find(x => x.type === 'shelf')) warn(`${nm}: lichte Tiefe ${Math.round(Dpass - inner.d0)} mm – KOMPLEMENT-Boden 58 braucht ${SHELF58_CLEAR}, daher nur 35er-Boden`, id);
        if (sh) {
          const ua = outerIsU1 ? inner.u1 - 1 - sh.w : inner.u0 + 1;   // an der Türseite
          boxR(frP, ua, ua + sh.w, zz - 16, zz, inner.d0 + 2, inner.d0 + 2 + sh.dep, { mat: 'item', color: INTERIOR.shelf.color, elemId: id });
          buyShelf(sh);
          sc.buy.push({ group: 'Beschläge', name: 'Bodenträger Ø5 mm (frei gebohrt, Blindeck)', art: '', qty: 4 });
        }
      }
      const dw = P.doorW[50], e = (500 - dw) / 2;
      const nb = Math.max(1, Math.floor((bOpen + 1) / 500));
      const bl = [];
      for (let k = 0; k < nb; k++) {
        const du0 = outerIsU1 ? u0 + Wb - e - dw - k * 500 : u0 + e + k * 500;
        const hinge = nb === 1 ? (outerIsU1 ? 'R' : 'L') : ((k % 2 === 0) === outerIsU1 ? 'R' : 'L');
        bl.push({ u0: du0, u1: du0 + dw, hinge, nominal: 50 });
        door(frP, id, du0, du0 + dw, d.doorBot, d.doorH, Dpass, hinge, { kind: 'pax', color: style.color, label: `${style.name} 50×${d.sizeKey}` });
        sc.buy.push({ group: 'Fronten', name: `${style.name} Tür 50×${d.sizeKey} cm`, art: style.art[`50x${d.sizeKey}`] || '–', qty: 1 });
        sc.buy.push({ group: 'Scharniere', name: 'hinge', art: 'hinge-main', qty: 1, hinge: true, main: true });
      }
      const inn = bl.reduce((a, x) => Math.min(a, x.u0), Infinity), out = bl.reduce((a, x) => Math.max(a, x.u1), -Infinity);
      // ohne Passleiste steht die Flanke direkt am Korpus: Eckblende nur bis zur Frontebene der Flanke
      // Flanke angestellt: hinter der Flanke keine Blende – die Seitenwand der Flanke schließt den Korpus
      const blStart = type === 'dock' || C.filler < M.doorT ? Dother + M.doorT : 1;
      const bl0 = outerIsU1 ? u0 + blStart : out + 2 * e, bl1 = outerIsU1 ? inn - 2 * e : u0 + Wb - blStart;
      if (bl1 - bl0 > 1) boxR(frP, bl0, bl1, d.doorBot, d.doorTop, Dpass, Dpass + M.doorT, { mat: 'filler', color: style.color, elemId: id, cut: cut(`${nm}: Eckblende`, t) });
      const lbl = type === 'dock' ? `${nm} (Flanke angestellt)` : `${nm} (Blindeck)`;
      sc.elements.push({ id, kind: 'cornerBlind', label: lbl, view: passRun, u0, u1: u0 + Wb, run: passRun, D: Dpass, inner });
      const hz = hingeZs(d.doorTop, d.doorH);
      drillSide(id, lbl, 'L', Dpass, d.plinth, H, bl.some(x => x.hinge === 'L') ? hz : [], true);
      drillSide(id, lbl, 'R', Dpass, d.plinth, H, bl.some(x => x.hinge === 'R') ? hz : [], true);
      if (nb > 1) warn(`${nm}: ${nb} Türen im Blindeck – innere Scharniere brauchen eine Mittelwand oder Pfosten`, id);
      topPart(frP, u0, Wb, Dpass, d.Htot, id, lbl, bl);
      if (d.topMode === 'box' && bl1 - bl0 > 1) boxR(frP, bl0, bl1, d.Htot - P.doorTopReveal + M.edgeGap, d.avail - P.doorTopReveal, Dpass, Dpass + M.doorT, { mat: 'filler', color: style.color, elemId: id, cut: cut(`${nm}: Eckblende Aufsatz`, t) });
    }
  }

  // Bett: Freiraum vor ausgeklapptem Bett prüfen
  for (const bed of sc.beds) {
    const el = sc.elements.find(e => e.id === bed.id);
    if (bed.run === 'right' || bed.run === 'left') {
      const reachX = bed.run === 'right' ? W - el.bed.openReach : el.bed.openReach;
      const opp = bed.run === 'right' ? s.runs.left.depth + M.doorT : W - s.runs.right.depth - M.doorT;
      const oppLen = bed.run === 'right' ? s.room.left : s.room.right;
      if (el.u0 < oppLen) {
        const free = bed.run === 'right' ? reachX - opp : opp - reachX;
        el.bed.passage = free;
        if (free < 400) warn(`Klappbett: ausgeklappt nur ${Math.round(free)} mm Durchgang zur gegenüberliegenden Zeile`, bed.id);
      }
    }
  }
  const prof = styleProfile(s);
  for (const dr of sc.doors) dr.profile = prof;
  if (d.topMode === 'box' && s.concept === '229') warn('Aufsatz über 236er-Korpus – Raumhöhe prüfen');
  return sc;
}
