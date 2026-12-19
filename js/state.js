// Zustand, Standardwerte, Persistenz
let idc = 1;
export const uid = (p = 's') => `${p}${Date.now().toString(36)}${(idc++).toString(36)}`;

// Raum nach Aufmaß: Hauptwand 3,42 m, Tür links ab 1,21 m (Rahmen 1,03 m), Raumtiefe 3,70 m,
// zwei Fenster (Leibung 1,09 m) in der Wand gegenüber, zwei Eichen-Schreibtische davor.
export function roomDefaults() {
  return {
    height: 2450, ceilingGap: 10,
    back: 3420,                // Hauptwand
    depth: 3700,               // Raumtiefe (Flankenwände) = 1210 + 1030 + 1460
    gap: 10,                   // Sicherheitsabstand Schrank – Wand / Tür
    left: 1210,                // Schrankzone Flanke links bis (Türrahmen) ab Hauptwand
    right: 2500,               // Schrankzone Flanke rechts bis ab Hauptwand
    door: { pos: 1210, width: 1030, leaf: 900, height: 2100, hinge: 'back' },   // linke Wand, ab Hauptwand
    windows: [ { pos: 370, width: 1090, sill: 900, height: 1300 }, { pos: 1980, width: 1090, sill: 900, height: 1300 } ], // Fensterwand, ab linker Wand
    desks: [ { pos: 215, width: 1400, depth: 800, height: 750 }, { pos: 1725, width: 1600, depth: 800, height: 750 } ],
  };
}

export function defaultState() {
  return {
    version: 15,
    room: roomDefaults(),
    concept: '229',            // '229' = PAX 236 + Zierleiste, '195' = PAX 201 + Aufsatzkorpus
    topBoxMin: 150,            // ab dieser Resthöhe wird ein Aufsatzkorpus gebaut, sonst Blende
    topFront: 'cut',           // 'cut' = PAX-Tür 229 gekürzt, 'mpx' = Multiplex-Front
    doorStyle: 'forsand_w',
    doorProfile: 'auto',       // 'auto' = wie Original-Modell, sonst flat/frame/grooves/mirror
    mat: {
      t: 18,                   // Multiplex Korpus
      backT: 6,                // Rückwand (Multiplex/HDF) in Nut
      grooveDepth: 8,          // Nuttiefe
      grooveInset: 12,         // Abstand Hinterkante -> Nut
      doorT: 20,               // Türstärke (für Darstellung)
      frameInset: 25,          // Rücksprung Sockelrahmen vorne
      frameCross: 600,         // max. Abstand Querriegel Sockelrahmen
      crownT: 18,              // Zierleiste Stärke
      handle: 0,               // Griff/Knopf-Tiefe (0 = Drucköffner/grifflos)
      density: 680,            // kg/m³ Birke-Multiplex
      edgeGap: 3,              // Fuge Front/Front
    },
    pax: {
      innerW: { 50: 464, 75: 714, 100: 964 },
      doorW: { 50: 495, 25: 245 },
      doorH: { 195: 1951, 229: 2294 },
      corpusH: { 195: 2012, 229: 2364 },
      doorTopReveal: 2,        // Tür-OK unter Korpus-OK
      doorBottomGap: 3,        // Luft Tür-UK zu Sockel
      hole: { d: 5, pitch: 32, front: 37, rear: 0, start: 32, endMargin: 32, depth: 12 }, // rear 0 = automatisch
      hingeEdge: 100,          // Topfmitte ab Türkante (oben/unten)
      plateHalf: 16,           // Montageplatte: Schrauben ±16 mm um Topfmitte
    },
    corners: {
      left: 'L', right: 'dock',   // 'L' | 'blindBack' | 'blindFlank' | 'none'
      open: 525,               // Öffnung L-Eck (wie PAX Eckanbauelement 52,5)
      blindOpen: 500,          // Öffnung Blindeck-Korpus (Altwert)
      blindOpenL: 500, blindOpenR: 500,  // Öffnung Blindeck je Seite (500 = 1 PAX-Tür)
      filler: 30,              // Passleiste Ecke (0 = Flanke direkt an den Korpus geschraubt)
      shelves: 4,              // Böden im Eckkorpus
      fillerL: 30, fillerR: 30, openL: 525, openR: 525, shelvesL: 4, shelvesR: 4,   // je Ecke
      adaptL: true, adaptR: true,   // Flanke angestellt: Hauptwand-Korpus anpassen
      stdWL: 1000, stdWR: 0,        // L-Eck: Hauptwand-Schenkel auf PAX-Breite (0 = aus Flankentiefe + Öffnung)
    },
    runs: {
      left:  { depth: 600, align: 'end',   autoFiller: false, fitGrid: true, maxDepth: 600, endCladding: true, sections: [] },
      back:  { depth: 600, align: 'start', autoFiller: true, sections: [   // 600 außen = 582 lichte Tiefe (KOMPLEMENT 58 passt)
        { id: uid(), type: 'pax', size: 100, doors: true, hinge: 'L', preset: 'shirts' },
        { id: uid(), type: 'custom', innerW: 464, fill: true, doors: false, hinge: 'R', material: 'oak', preset: 'shelves' },   // offenes Regal aus Eiche, füllt den Rest
      ] },
      right: { depth: 600, align: 'start', autoFiller: false, endCladding: true, sections: [
        { id: uid(), type: 'bed' },
      ] },
    },
    bed: {
      matW: 1600, matL: 2000, matH: 200, clear: 10,
      rost: '1x160',           // '1x160' (IKEA LURÖY + SKORVA-Mittelbalken) | '2x80'
      midBeam: true,           // Mittelbalken unter 160er-Rost
      shiftAuto: false,        // true = Bettkasten eingeklappt so weit hoch wie möglich (Fußende bündig mit Front)
      frameShift: 0,           // manuelle Verschiebung nach oben (mm)
      // Seile direkt auf eine Rolladenwelle (SW60) mit Rohrmotor: je Seite ein Seil vom Bettrahmen (Zarge) über
      // einen Umlenkpunkt am Korpus auf die Welle. Welle über dem Korpus (hinter der Zierleiste) oder innen ganz oben.
      // auto = Anschläge optimieren; model 'auto' = kleinster passender Motor.
      lift: { auto: true, mount: 'above', model: 'auto', bOver: 150, minRate: 2, eta: 0.95, etaB: 0.9, ropeD: 6, safety: 1.25, customNm: 50, customRpm: 15, customTurns: 22, bY: 100, bZ: 600, pD: 250, pZ: 2200 },
      backStiff: true,         // Rückwand innen mit senkrechtem + waagerechtem Riegel aussteifen
      stiffW: 100, stiffT: 18, // Streifenbreite / -stärke
      rostH: 55, airGap: 12,
      frameT: 18, frameH: 180, frontT: 15,
      mechClear: 25,           // seitlicher Platz Zarge–Schrankseite (Lagerböcke)
      axisAuto: true,          // Achse auf Höhe Unterkante Fronten
      pivotH: 68,              // Achshöhe über Boden (wenn nicht automatisch)
      axisInset: 38,           // Achse hinter Korpusvorderkante
      rodD: 25,                // Rundstahl-Achse Ø
      raise: 0,                // Lattenrost höher setzen (mehr Liegehöhe, mehr Tiefe)
      sideGap: 5,              // Spalt Bettfront – Schrankseite (Front schwenkt zwischen den Seiten)
      flushCorner: true,       // Seitenwand zur Ecke bis zur Frontebene vorziehen
      flushEnd: true,          // Seitenwand am freien Ende bis zur Frontebene vorziehen
      cabinetH: 2364,
      depthMode: 'min',
      cladding: 'pax',         // 'pax' = Bettfront aus PAX-Türen (50/25), 'none' = ohne
      widthGrid: 250,          // Bettschrankbreite auf dieses Raster aufrunden
      matKg: 28, rostKg: 9,
    },
    plinthH: 30,               // Sockel-/Podesthöhe aller Korpusse (Korpus + Türen wandern mit)
    view: { frontMode: 'doors', cutZ: 1000, bedAngle: 0 },
    cut: { kerf: 4, sheetW: 2500, sheetH: 1250, oakW: 2400, oakH: 600, rotate: true },   // Schnittplan (Eiche: Leimholzplatte)
    prices: { door: 50, doorBare: 35, door25: '', door25Bare: '', arts: {}, items: {} },   // arts: eigene Art.-Nr. je Tür/Variante   // Front mit Scharnieren / ohne Scharniere; übrige Preise in der Einkaufsliste
    // Aktion: x € je volle y € Einkaufswert PAX/KOMPLEMENT
    promo: { on: true, name: 'IKEA Family Angebot', per: 100, off: 10, from: '2026-10-30', to: '2026-11-30' },
  };
}

const KEY = 'schrankplaner.v2';
export function saveLocal(s) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { /* ignore */ } }
export function loadLocal() {
  try { const t = localStorage.getItem(KEY); if (t) return migrate(JSON.parse(t)); } catch (e) { /* ignore */ }
  return null;
}

export function migrate(s) {
  const d = defaultState();
  if (!s || ![2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15].includes(s.version)) return d;
  if (s.version === 2) { s.version = 3; if (s.runs && s.runs.left) s.runs.left.autoFiller = false; }
  if (s.version === 3) {
    // neues Aufmaß übernehmen, Raumhöhe/Deckenluft behalten
    s.version = 4;
    s.room = { ...roomDefaults(), height: s.room.height, ceilingGap: s.room.ceilingGap };
    s.runs.left.fitGrid = true; s.runs.left.maxDepth = 580;
    s.runs.right.autoFiller = false;
  }
  if (s.version === 4) {
    // Bett: Fronten schwenken zwischen den Seiten, Bettschrank direkt an die Hauptwand geschraubt
    s.version = 5;
    if (s.corners) s.corners.filler = 0;
  }
  if (s.version === 5) {
    // Eckwerte je Seite, Bettschrank-Seiten je Seite
    s.version = 6;
    const c = s.corners || {};
    for (const k of ['filler', 'open', 'shelves']) { if (c[k] !== undefined) { c[k + 'L'] = c[k]; c[k + 'R'] = c[k]; } }
    if (s.bed) { const f = s.bed.sideFlush !== false; s.bed.flushCorner = f; s.bed.flushEnd = f; delete s.bed.sideFlush; }
  }
  if (s.version === 6) {
    // Ecke rechts: Flanke angestellt mit Korpus-Anpassung; kleinstes Element der Hauptwand: offen, Eiche
    s.version = 7;
    s.corners.right = 'dock'; s.corners.adaptR = true; s.corners.adaptL = true;
    const secs = (s.runs.back.sections || []).filter(x => x.type === 'pax' || x.type === 'custom');
    const wOf = x => x.type === 'pax' ? x.size * 10 : x.innerW;
    const small = secs.sort((a, b) => wOf(a) - wOf(b))[0];
    if (small && secs.length > 1) {
      small.doors = false; small.material = 'oak';
      if (small.items) small.items.forEach(i => { if (i.type === 'shelf' || i.type === 'glass') i.type = 'ownShelf'; });
    }
  }
  if (s.version === 7) {
    // Bett: IKEA LURÖY 160×200 mit SKORVA-Mittelbalken
    s.version = 8;
    if (s.bed) { s.bed.rost = '1x160'; s.bed.midBeam = true; }
  }
  if (s.version === 8) {
    // Gasdruckfedern entfallen, stattdessen Seilzug mit Flaschenzug
    s.version = 9;
    if (s.bed) for (const k of ['gas', 'gasSpec', 'gasOptMsg', 'gasOptOk', 'gripH']) delete s.bed[k];
  }
  if (s.version === 9) {
    // Flaschenzug entfällt, stattdessen Seilwinde mit Kurbel
    s.version = 10;
    if (s.bed) { if (s.bed.rope && s.bed.rope.pos) s.bed.winch = { pos: s.bed.rope.pos }; delete s.bed.rope; }
  }
  if (s.version === 10) {
    // Seilwinde entfällt, stattdessen Linearantrieb im Eckschrank
    s.version = 11;
    if (s.bed) delete s.bed.winch;
  }
  if (s.version === 11) {
    // ein Antrieb ohne Übersetzung, Anschläge frei
    s.version = 12;
    if (s.bed) delete s.bed.lift;
  }
  if (s.version === 12) {
    // Rolladenmotor statt Linearantrieb; Sockelhöhe als Parameter
    s.version = 13;
    if (s.bed) delete s.bed.lift;
  }
  if (s.version === 13) {
    // Finale Aufteilung Hauptwand: L-Eck links auf PAX 100, offenes Eichenregal füllt den Rest
    s.version = 14;
    if (s.corners && s.corners.left === 'L' && s.corners.stdWL === undefined) s.corners.stdWL = 1000;
    for (const sec of (s.runs && s.runs.back && s.runs.back.sections) || []) {
      if (sec.material === 'oak' && !sec.doors && (sec.type === 'pax' || sec.type === 'custom')) {
        if (sec.type === 'pax') { sec.innerW = s.pax.innerW[sec.size] || 464; sec.type = 'custom'; }
        sec.fill = true;
      }
    }
  }
  if (s.version === 14) {
    // Standardtiefe 600 außen (582 lichte Tiefe, KOMPLEMENT-Böden 58 passen); bisherige 580 umstellen
    s.version = 15;
    for (const k of ['left', 'back', 'right']) {
      const r = s.runs && s.runs[k]; if (!r) continue;
      if (+r.depth === 580) r.depth = 600;
      if (+r.maxDepth === 580) r.maxDepth = 600;
    }
  }
  const merge = (a, b) => {
    for (const k of Object.keys(a)) {
      if (b[k] === undefined) b[k] = a[k];
      else if (a[k] && typeof a[k] === 'object' && !Array.isArray(a[k]) && typeof b[k] === 'object') merge(a[k], b[k]);
    }
    return b;
  };
  return merge(d, s);
}
