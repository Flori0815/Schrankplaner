import { defaultState, loadLocal, saveLocal, migrate, uid } from './state.js?v=54';
import { buildScene, derive, normalize, presetItems, PRESETS, RUN_KEYS, RUN_NAMES, runRange, zoneState, sectionWidth, sectionLabel, holeZs, bedDims, rearRow, bedMinDepth } from './build.js?v=54';
import { cutList, shopList, promoCalc, drillData, toCSV } from './lists.js?v=54';
import { renderFront, renderTop, renderDrill, panZoom } from './svg2d.js?v=54';
import { renderSection, sectionRange } from './sections.js?v=54';
import { liftEval } from './bedphys.js?v=54';
import { frontPlan, sheetPlan, renderFrontPlan, renderSheet } from './cutplan.js?v=54';
import { DOOR_STYLES, INTERIOR, PROFILES, ROLLER_MOTORS } from './catalog.js?v=54';

let S = loadLocal() || defaultState();
normalize(S);
let sel = null, tab = 'front', sc = null, drills = [], drillSel = 0;
const zoom = { front: {}, top: {}, drill: {}, sec: {} };
let secType = 'quer', secPos = null, secKey = '';
let fplan = null, splan = null;
let v3d = null, doorsOpen = false, bedOpen = false;

const $ = q => document.querySelector(q);
const side = $('#side'), insp = $('#insp'), view = $('#view'), view3d = $('#view3d'), tb = $('#toolbar');
const r0 = v => Math.round(v);
const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

function getP(path) { return path.split('.').reduce((o, k) => o[k], S); }
function setP(path, v) { const ks = path.split('.'); const last = ks.pop(); ks.reduce((o, k) => o[k], S)[last] = v; }
function findSec(id) { for (const k of RUN_KEYS) { const i = S.runs[k].sections.findIndex(x => x.id === id); if (i >= 0) return { run: k, i, sec: S.runs[k].sections[i] }; } return null; }

const num = (label, path, step = 1, extra = '') => `<div class="f"><label>${label}</label><input type="number" step="${step}" data-path="${path}" value="${getP(path)}" ${extra}></div>`;
const selF = (label, path, opts) => `<div class="f"><label>${label}</label><select data-path="${path}">${opts.map(([v, t]) => `<option value="${v}" ${String(getP(path)) === String(v) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></div>`;
const chk = (label, path) => `<div class="f"><label>${label}</label><input type="checkbox" data-path="${path}" ${getP(path) ? 'checked' : ''}></div>`;

// ---------------- Seitenleiste ----------------
function renderSide() {
  const d = sc.d, keepOpen = [...side.querySelectorAll('details')].map(x => x.open);
  const cornerOpts = [['L', 'L-Eck (2 Türen, wie PAX Eckanbau)'], ['blindBack', 'Blindeck – Hauptwand läuft durch'], ['dock', 'Flanke angestellt (vollständiger Korpus vor Blindeck)'], ['blindFlank', 'Blindeck – Flanke läuft durch'], ['none', 'Stoß ohne Eckkorpus']];
  let h = `<details open><summary>Raum</summary>
    ${num('Raumhöhe', 'room.height')}${num('Luft zur Decke', 'room.ceilingGap')}
    ${num('Hauptwand', 'room.back')}${num('Raumtiefe (Flankenwände)', 'room.depth')}${num('Abstand Schrank–Wand/Tür', 'room.gap')}
    ${num('Schrankzone links bis (ab Hauptwand)', 'room.left')}${num('Schrankzone rechts bis (ab Hauptwand)', 'room.right')}
    <div class="info">Links endet die Schrankzone am Türrahmen, abzüglich Sicherheitsabstand.</div></details>
  <details><summary>Tür, Fenster, Schreibtische</summary>
    <b class="info">Zimmertür (linke Wand)</b>
    ${num('Rahmen ab Hauptwand', 'room.door.pos')}${num('Rahmenbreite', 'room.door.width')}${num('Türblatt (Schwenkradius)', 'room.door.leaf')}${num('Höhe', 'room.door.height')}
    ${selF('Band (Scharnier)', 'room.door.hinge', [['back', 'zur Hauptwand hin'], ['front', 'zur Fensterwand hin']])}
    ${S.room.windows.map((w, i) => `<b class="info">Fenster ${i + 1} (ab linker Wand)</b>${num('Position', `room.windows.${i}.pos`)}${num('Breite (Leibung)', `room.windows.${i}.width`)}${num('Brüstung', `room.windows.${i}.sill`)}${num('Höhe', `room.windows.${i}.height`)}`).join('')}
    ${S.room.desks.map((k, i) => `<b class="info">Schreibtisch ${i + 1} (ab linker Wand)</b>${num('Position', `room.desks.${i}.pos`)}${num('Breite', `room.desks.${i}.width`)}${num('Tiefe', `room.desks.${i}.depth`)}`).join('')}
    <div class="note">Fensterbrüstung/-höhe, Türblatt und Anschlagseite sind angenommen – bitte nachmessen.</div></details>
  <details open><summary>Höhenaufbau</summary>
    ${selF('Konzept', 'concept', [['229', 'PAX 236 (Tür 229) + Zierleiste'], ['195', 'PAX 201 (Tür 195) + Aufsatz']])}
    ${num('Sockel-/Podesthöhe (alle Korpusse)', 'plinthH', 5)}
    ${d.topMode === 'box' ? selF('Aufsatzfronten', 'topFront', [['cut', 'PAX-Tür 229 kürzen'], ['mpx', 'Multiplex-Front']]) : ''}
    <div class="kv"><span>Sockelrahmen</span><b>${r0(d.plinth)} mm</b><span>Korpuskasten</span><b>${r0(d.Htot - d.plinth)} mm</b>
    <span>Korpus OK</span><b>${r0(d.Htot)} mm</b><span>frei über dem Korpus</span><b>${r0(d.Ht)} mm</b><span>Tür (${d.sizeKey})</span><b>${d.doorH} mm, UK ${r0(d.doorBot)}</b>
    <span>${d.topMode === 'box' ? 'Aufsatz' : 'Zierleiste'}</span><b>${r0(d.Ht)} mm</b><span>Innenhöhe</span><b>${r0(d.intH)} mm</b></div>
    ${selF('Türmodell', 'doorStyle', Object.entries(DOOR_STYLES).map(([k, v]) => [k, `${v.name} (${PROFILES[v.profile]})`]))}
    ${selF('Türprofil', 'doorProfile', [['auto', 'wie Original-Modell'], ...Object.entries(PROFILES)])}</details>
  <details open><summary>Aufteilung</summary>`;
  h += layoutPanel();
  h += `</details>
  <details><summary>Klappbett</summary>${bedFields()}</details>
  <details><summary>Material & Konstruktion</summary>
    ${num('Multiplex Korpus', 'mat.t')}${num('Rückwand', 'mat.backT')}${num('Nuttiefe', 'mat.grooveDepth')}${num('Nut ab Hinterkante', 'mat.grooveInset')}
    ${num('Türstärke', 'mat.doorT')}${num('Fuge Fronten', 'mat.edgeGap', 0.5)}${num('Sockelrahmen Rücksprung', 'mat.frameInset')}${num('Querriegel max. Abstand', 'mat.frameCross')}
    ${num('Zierleiste Stärke', 'mat.crownT')}${num('Griff/Knopf-Tiefe (0 = grifflos)', 'mat.handle')}${num('Dichte kg/m³', 'mat.density')}${num('Min. Aufsatzhöhe', 'topBoxMin')}</details>
  <details><summary>PAX-Maße & Lochraster</summary>
    <div class="note">Werte vor dem Bohren an einem Original-KOMPLEMENT-Teil und an den vorgebohrten Türen nachmessen.</div>
    ${num('Innenbreite 50', 'pax.innerW.50')}${num('Innenbreite 75', 'pax.innerW.75')}${num('Innenbreite 100', 'pax.innerW.100')}
    ${num('Türbreite 50', 'pax.doorW.50')}${num('Türbreite 25', 'pax.doorW.25')}${num('Türhöhe 195', 'pax.doorH.195')}${num('Türhöhe 229', 'pax.doorH.229')}
    ${num('Korpus OK 201er', 'pax.corpusH.195')}${num('Korpus OK 236er', 'pax.corpusH.229')}${num('Tür unter Korpus-OK', 'pax.doorTopReveal')}${num('Luft Tür-UK/Sockel', 'pax.doorBottomGap')}
    ${num('Loch Ø', 'pax.hole.d', 0.5)}${num('Lochabstand', 'pax.hole.pitch')}${num('Lochreihe vorn', 'pax.hole.front')}${num('Lochreihe hinten (0=auto)', 'pax.hole.rear')}
    ${num('1. Loch über Boden', 'pax.hole.start')}${num('Abstand letztes Loch', 'pax.hole.endMargin')}${num('Bohrtiefe', 'pax.hole.depth')}
    ${num('Scharnier ab Türkante', 'pax.hingeEdge')}${num('Montageplatte ±', 'pax.plateHalf')}</details>
  <details open><summary>Hinweise (${sc.warnings.length})</summary>${sc.warnings.length ? sc.warnings.map(w => `<div class="warn" ${w.id ? `data-act="select" data-id="${w.id}"` : ''}>⚠ ${esc(w.m)}</div>`).join('') : '<div class="ok">Keine Konflikte gefunden.</div>'}</details>`;
  const st = side.scrollTop;
  side.innerHTML = h;
  side.querySelectorAll('details').forEach((x, i) => { if (keepOpen.length) x.open = keepOpen[i] ?? x.open; });
  side.scrollTop = st;
}

// ---------------- Aufteilung: Wände als Ketten mit Breitenregeln ----------------
// Regeln: 🔒 Standard · 📏 Sondermaß fest · ⇠ abgeleitet · ↔ füllt den Rest
const RULE = { std: ['🔒', 'Standard', 'r-std'], fix: ['📏', 'Sondermaß fest', 'r-fix'], der: ['⇠', 'abgeleitet', 'r-der'], rest: ['↔', 'füllt den Rest', 'r-rest'], gap: ['·', 'Rest', 'r-gap'] };
const CORNER_NAMES = { L: 'L-Eck', blindBack: 'Blindeck', dock: 'Flanke angestellt', blindFlank: 'Blindeck (Flanke)', none: 'Stoß' };

function layoutGlieder(k) {
  const run = S.runs[k], dm = sc.dims[k], g = +S.room.gap || 0, out = [];
  const cornerEl = sd => sc.elements.find(e => e.id === `corner_${sd}` && e.view === 'back' && !e.alias);
  const cornerGlied = (sd, w, where) => {
    const ty = S.corners[sd], K = sd === 'left' ? 'L' : 'R', std = +S.corners['stdW' + K] || 0;
    const nm = `Ecke ${sd === 'left' ? 'links' : 'rechts'} · ${CORNER_NAMES[ty] || ty}`;
    if (ty === 'none') return { kind: 'corner', id: `corner_${sd}`, label: nm, w, rule: 'der', why: 'kein Eckkorpus' };
    if (where === 'back' && ty === 'L') return { kind: 'corner', id: `corner_${sd}`, label: nm, w, rule: std > 0 ? 'std' : 'der', why: std > 0 ? `PAX ${std / 10}` : 'aus Tiefe Flanke + Öffnung', ctrl: 'cornerStd', sd };
    if (where === 'back') return { kind: 'corner', id: `corner_${sd}`, label: nm, w, rule: 'der', why: ty === 'blindFlank' ? 'aus Tiefe Flanke + Abstand' : `aus Tiefe Flanke ${r0(S.runs[sd].depth)} + Abstand + Blindöffnung`, sd };
    return { kind: 'corner', id: `corner_${sd}`, label: nm, w, rule: 'der', why: ty === 'L' ? 'aus Tiefe Hauptwand + Öffnung' : ty === 'blindFlank' ? 'aus Tiefe Hauptwand + Abstand + Blindöffnung' : 'aus Tiefe Hauptwand + Abstand', sd };
  };
  const secGlieder = () => run.sections.map((sec, i) => {
    const w = sectionWidth(S, sec), base = { kind: 'sec', id: sec.id, sec, i, label: sectionLabel(S, sec), w, gap: +sec.gap || 0 };
    if (sec.type === 'pax') return { ...base, label: `PAX ${sec.size}${sec.material === 'oak' ? ' Eiche' : ''}`, rule: 'std', why: `innen ${S.pax.innerW[sec.size]}` };
    if (sec.type === 'custom') return { ...base, label: `Sonder${sec.material === 'oak' ? ' Eiche' : ''}${sec.doors ? '' : ' offen'}`, rule: sec.fill ? 'rest' : 'fix', why: `innen ${r0(sec.innerW)}` };
    if (sec.type === 'filler') return { ...base, label: 'Passblende', rule: 'fix', why: '' };
    if (sec.type === 'bed') return { ...base, label: 'Klappbett', rule: 'der', why: 'aus Matratze + Frontraster' };
    return { ...base, rule: 'fix' };
  });
  const restG = (w, where) => ({ kind: 'rest', label: run.autoFiller ? 'Passblende (Rest)' : 'frei (Rest)', w, rule: 'gap', where });
  if (k === 'back') {
    const L = S.room.back - 2 * g, cl = cornerEl('left'), cr = cornerEl('right');
    out.push(cornerGlied('left', cl ? cl.u1 - cl.u0 : dm.ua, 'back'));
    if (dm.startFill > 0.5) out.push(restG(dm.startFill, 'start'));
    out.push(...secGlieder());
    if (dm.endFill > 0.5) out.push(restG(dm.endFill, 'end'));
    out.push(cornerGlied('right', cr ? cr.u1 - cr.u0 : L - dm.ub, 'back'));
  } else {
    const L = (k === 'left' ? S.room.left : S.room.right) - 2 * g;
    const cornerAtStart = k === 'right';
    const corner = cornerGlied(k, cornerAtStart ? dm.ua : L - dm.ub, 'flank');
    const freeEnd = { kind: 'end', label: k === 'left' ? 'bis Tür' : 'frei', w: 0, rule: 'der', why: '' };
    if (cornerAtStart) out.push(corner);
    if (dm.startFill > 0.5) out.push(restG(dm.startFill, 'start'));
    out.push(...secGlieder());
    if (dm.endFill > 0.5) out.push(restG(dm.endFill, 'end'));
    if (!cornerAtStart) out.push(corner);
  }
  return out;
}

function gliedCtrl(k, gl) {
  if (gl.kind === 'corner' && gl.ctrl === 'cornerStd') {
    const K = gl.sd === 'left' ? 'L' : 'R';
    return `<select data-path="corners.stdW${K}" title="Breitenregel Hauptwand-Schenkel">${[[1000, '🔒 PAX 100'], [750, '🔒 PAX 75'], [500, '🔒 PAX 50'], [0, '⇠ aus Flanke + Öffnung']].map(([v, t]) => `<option value="${v}" ${+S.corners['stdW' + K] === v ? 'selected' : ''}>${t}</option>`).join('')}</select>`;
  }
  if (gl.kind === 'sec') {
    const p = `runs.${k}.sections.${gl.i}`, sec = gl.sec;
    if (sec.type === 'pax') return `<select data-path="${p}.size">${[50, 75, 100].map(z => `<option value="${z}" ${sec.size === z ? 'selected' : ''}>🔒 PAX ${z}</option>`).join('')}</select>`;
    if (sec.type === 'custom') return `<select data-path="${p}.fill">${[[0, '📏 fest'], [1, '↔ Rest']].map(([v, t]) => `<option value="${v}" ${(sec.fill ? 1 : 0) === v ? 'selected' : ''}>${t}</option>`).join('')}</select>` + (sec.fill ? '' : `<input class="w" type="number" data-path="${p}.outer" data-outer="1" value="${r0(gl.w)}" title="Außenbreite">`);
    if (sec.type === 'filler') return `<input class="w" type="number" data-path="${p}.outer" data-outer="1" value="${r0(gl.w)}" title="Breite">`;
  }
  if (gl.kind === 'rest') return `<select data-path="runs.${k}.autoFiller">${[[1, 'Passblende'], [0, 'offen lassen']].map(([v, t]) => `<option value="${v}" ${(S.runs[k].autoFiller ? 1 : 0) === v ? 'selected' : ''}>${t}</option>`).join('')}</select>`;
  return '';
}

function depthRow(k) {
  const run = S.runs[k], hasBed = run.sections.some(x => x.type === 'bed');
  const row = (sym, ctrl, why) => `<div class="glied"><span class="sym">${sym}</span><span class="gl">Tiefe <small>${esc(why)}</small></span><span class="gc">${ctrl}</span><b>${r0(run.depth)}</b></div>`;
  if (k === 'back') return row('🔒', `<input class="w" type="number" step="5" data-path="runs.back.depth" value="${run.depth}" list="depths">`, 'fest');
  if (hasBed) {
    const ctrl = `<select data-path="bed.depthMode"><option value="min" ${S.bed.depthMode === 'min' ? 'selected' : ''}>⇠ aus Klappbett</option><option value="run" ${S.bed.depthMode !== 'min' ? 'selected' : ''}>🔒 fest</option></select>` + (S.bed.depthMode === 'min' ? '' : `<input class="w" type="number" step="5" data-path="runs.${k}.depth" value="${run.depth}">`);
    return row(S.bed.depthMode === 'min' ? '⇠' : '🔒', ctrl, S.bed.depthMode === 'min' ? `so tief wie das Bett braucht (${bedMinDepth(S)})` : 'fest');
  }
  const K = k === 'left' ? 'L' : 'R', std = +S.corners['stdW' + K] || 0, isL = S.corners[k] === 'L';
  const why = run.fitGrid ? (isL && std > 0 ? `aus Eck-Raster: ${std} − Öffnung ${+(S.corners['open' + K] || 525)}` : 'Hauptwand-Mitte ins 500er-Raster (max. ' + (run.maxDepth || 600) + ')') : 'fest';
  const ctrl = `<select data-path="runs.${k}.fitGrid"><option value="1" ${run.fitGrid ? 'selected' : ''}>⇠ aus Raster</option><option value="0" ${run.fitGrid ? '' : 'selected'}>🔒 fest</option></select>` +
    (run.fitGrid ? (isL && std > 0 ? '' : `<input class="w" type="number" step="5" data-path="runs.${k}.maxDepth" value="${run.maxDepth || 600}" title="max. Tiefe">`) : `<input class="w" type="number" step="5" data-path="runs.${k}.depth" value="${run.depth}" list="depths">`);
  return row(run.fitGrid ? '⇠' : '🔒', ctrl, why);
}

function layoutPanel() {
  let h = `<datalist id="depths"><option value="600"><option value="580"><option value="350"></datalist>
    <div class="legend-rules">${['std', 'fix', 'der', 'rest'].map(r => `<span class="${RULE[r][2]}">${RULE[r][0]} ${RULE[r][1]}</span>`).join('')}</div>`;
  for (const k of ['back', 'left', 'right']) {
    const run = S.runs[k], dm = sc.dims[k], gl = layoutGlieder(k);
    const tot = gl.reduce((a, x) => a + Math.max(0, x.w), 0) || 1;
    const fills = run.sections.filter(x => x.type === 'custom' && x.fill).length;
    h += `<div class="run"><h4>${RUN_NAMES[k]} <small class="info">Wand ${r0((k === 'back' ? S.room.back : k === 'left' ? S.room.left : S.room.right) - 2 * (+S.room.gap || 0))} = Σ Glieder</small> <button class="mini" data-act="autofill" data-run="${k}" title="Mit PAX-Korpussen auffüllen">Auto</button></h4>`;
    // Balken
    h += `<div class="chain">${gl.filter(x => x.w > 0.5).map(x => `<div class="${RULE[x.rule][2]}${x.id && x.id === sel ? ' on' : ''}" style="flex:${Math.max(x.w, tot * 0.06)}" ${x.id ? `data-act="select" data-id="${x.id}"` : ''} title="${esc(x.label)} – ${RULE[x.rule][1]}${x.why ? ': ' + esc(x.why) : ''} (${r0(x.w)} mm)"><span>${RULE[x.rule][0]}</span><b>${r0(x.w)}</b></div>`).join('')}</div>`;
    // Glieder
    for (const x of gl) {
      if (x.kind === 'end') continue;
      const btn = x.kind === 'sec' ? `<span class="gb"><button class="mini" data-act="up" data-id="${x.id}">↑</button><button class="mini" data-act="down" data-id="${x.id}">↓</button><button class="mini" data-act="del" data-id="${x.id}">✕</button></span>` : '<span class="gb"></span>';
      h += `<div class="glied ${x.id && x.id === sel ? 'sel' : ''}" ${x.id ? `data-act="select" data-id="${x.id}"` : ''}><span class="sym ${RULE[x.rule][2]}">${RULE[x.rule][0]}</span>
        <span class="gl">${x.gap ? `<small class="info">↔${r0(x.gap)}</small> ` : ''}${esc(x.label)}${x.why ? ` <small>${esc(x.why)}</small>` : ''}</span><span class="gc">${gliedCtrl(k, x)}</span><b>${r0(x.w)}</b>${btn}</div>`;
    }
    h += depthRow(k);
    // Prüfung Ausgleich
    if (fills > 1) h += `<div class="warn">Mehr als ein Element „füllt den Rest“ – der Rest wird aufgeteilt.</div>`;
    else if (!fills && Math.abs(dm.free) > 0.5) h += `<div class="${dm.free < 0 ? 'warn' : 'info'}">${dm.free < 0 ? `${r0(-dm.free)} mm zu lang` : `Rest ${r0(dm.free)} mm`} – kein Element füllt den Rest. ${dm.free > 0 ? selF('Rest liegt', `runs.${k}.align`, [['start', 'am Ende'], ['center', 'beidseitig'], ['end', 'am Anfang']]) : ''}</div>${restButtons(k, dm.free)}`;
    else if (fills === 1) h += `<div class="info">Ausgleich: ${esc(sectionLabel(S, run.sections.find(x => x.type === 'custom' && x.fill)))} nimmt den Rest auf.</div>`;
    if (k !== 'back') h += chk('Offene Seite mit Fronten verkleiden (Abschlusswange)', `runs.${k}.endCladding`);
    h += `<div class="addrow">${[50, 75, 100].map(z => `<button class="mini" data-act="add" data-run="${k}" data-type="pax" data-size="${z}">+${z}</button>`).join('')}
      <button class="mini" data-act="add" data-run="${k}" data-type="custom">+Sonder</button><button class="mini" data-act="add" data-run="${k}" data-type="filler">+Blende</button>
      ${run.sections.some(x => x.type === 'bed') ? '' : `<button class="mini" data-act="add" data-run="${k}" data-type="bed">+Klappbett</button>`}</div></div>`;
  }
  h += cornerClearInfo();
  h += `<div class="note">Ecken (Variante, Öffnung, Abstand, Innenleben): Ecke im Balken anklicken → Einstellungen rechts.</div>`;
  return h;
}

function cornerFields(sd) {
  const K = sd === 'left' ? 'L' : 'R', ty = S.corners[sd];
  const cornerOpts = [['L', 'L-Eck (2 Türen, wie PAX Eckanbau)'], ['blindBack', 'Blindeck – Hauptwand läuft durch'], ['dock', 'Flanke angestellt (vollständiger Korpus vor Blindeck)'], ['blindFlank', 'Blindeck – Flanke läuft durch'], ['none', 'Stoß ohne Eckkorpus']];
  let h = `<div class="run"><h4>Ecke ${sd === 'left' ? 'links' : 'rechts'}</h4>${selF('Variante', `corners.${sd}`, cornerOpts)}`;
  if (ty === 'L') {
    h += num('Öffnung L-Eck (Tür + Fugen)', `corners.open${K}`);
    h += selF('Hauptwand-Schenkel', `corners.stdW${K}`, [[0, 'aus Flankentiefe + Öffnung'], [1000, 'PAX 100 (innen 964 – IKEA-Böden passen)'], [750, 'PAX 75 (innen 714)'], [500, 'PAX 50 (innen 464)']]);
    if (+S.corners['stdW' + K] > 0) h += `<div class="info">Die Flankentiefe ergibt sich aus Schenkel − Öffnung (${+S.corners['stdW' + K] - +(S.corners['open' + K] || 525)} mm), wenn „Tiefe an Türraster anpassen“ aktiv ist.</div>`;
  }
  else {
    h += num(ty === 'dock' ? 'Abstand Flanke ↔ Korpus Hauptwand (0 = direkt)' : 'Passleiste: Abstand Flanke ↔ Front Hauptwand', `corners.filler${K}`);
    if (ty !== 'none') h += num('Öffnung Blindeck', `corners.blindOpen${K}`);
    if (ty === 'dock') h += chk('Hauptwand-Korpus anpassen (Deckel/Boden mit Ecke, Wandseite tiefer)', `corners.adapt${K}`) + '<div class="info">Die Seitenwand der Flanke schließt den Hauptwand-Korpus; hinter der Flanke gibt es keine Eckblende.</div>';
  }
  if (ty !== 'none') {
    const items = S.corners['items' + K];
    if (!Array.isArray(items) || !items.length) h += num('Böden im Eckkorpus (gleichmäßig)', `corners.shelves${K}`);
    else {
      h += '<b class="info">Innenleben (Höhe über Boden: Boden = Oberkante, Stange = Achse)</b>';
      items.forEach((it, j) => {
        h += `<div class="f"><label>${it.type === 'rod' ? 'Stange' : 'Boden'} ${j + 1}</label><span><input type="number" step="32" value="${Math.round(it.z)}" data-path="corners.items${K}.${j}.z" style="width:80px"> mm <button class="mini" data-act="citem-del" data-k="${K}" data-j="${j}">✕</button></span></div>`;
      });
    }
    h += `<div class="addrow"><button class="mini" data-act="citem-add" data-k="${K}" data-type="shelf">+ Boden</button><button class="mini" data-act="citem-add" data-k="${K}" data-type="rod">+ Stange</button>${Array.isArray(items) && items.length ? `<button class="mini" data-act="citem-even" data-k="${K}">gleichmäßig verteilen</button><button class="mini ghost" data-act="citem-reset" data-k="${K}">zurück auf n Böden</button>` : ''}</div>`;
  }
  return h + '</div>';
}

function cornerClearInfo() {
  const cc = sc.cornerClear || {}, out = [];
  for (const sd of ['left', 'right']) {
    const c = cc[sd]; if (!c || c.kind === 'none') continue;
    out.push(`<div class="${c.clear < c.need ? 'warn' : 'info'}">Ecke ${sd === 'left' ? 'links' : 'rechts'}: ${r0(c.clear)} mm Luft für ${c.kind === 'bed' ? 'die Bettfront' : 'die Tür'} an der Ecke (nötig ≥ ${c.need}).</div>`);
  }
  return out.join('') + `<div class="info">Die Passleiste hält die Front der Flanke vor der ${S.mat.doorT} mm vorstehenden Front der Hauptwand frei. 0 = Flanke direkt an den Korpus der Hauptwand geschraubt.</div>`;
}

function restButtons(k, free) {
  const out = [];
  for (const sd of ['left', 'right']) {
    const ty = S.corners[sd];
    if ((k === 'back' && ty === 'blindBack') || (k === sd && ty === 'blindFlank'))
      out.push(`<button class="mini" data-act="rest" data-side="${sd}" data-free="${free}">Rest → Blindeck ${sd === 'left' ? 'links' : 'rechts'}</button>`);
  }
  return out.length ? `<div class="addrow">${out.join('')}</div>` : '';
}

const kg = n => (n / 9.81);
function handText(r) {
  if (!r) return '–';
  if (r.slack) return 'Bett fällt hier nicht von selbst – von Hand anschieben';
  if (r.noHold) return 'Seil kann nicht halten';
  return `Motor ${r.M.toFixed(1)} Nm zum Zuziehen · ${r.rate.toFixed(1)} mm Seil/°`;
}
function forceChart(crv, ang, nom) {
  const W = 300, H = 150, pad = 34, fin = v => Number.isFinite(v) ? v : 0;
  const ymax = Math.max((nom || 0) * 1.15, 5, ...crv.map(p => fin(p.M))) * 1.05;
  const X = a => pad + (W - pad - 6) * a / 90, Y = v => H - 16 - (H - 28) * Math.min(v, ymax) / ymax;
  const pl = k => crv.map(p => `${X(p.a)},${Y(fin(p[k]))}`).join(' ');
  let t = `<line x1="${pad}" y1="${Y(0)}" x2="${W - 6}" y2="${Y(0)}" class="zero"/><line x1="${pad}" y1="6" x2="${pad}" y2="${H - 16}" class="ax"/>`;
  for (const a of [0, 30, 60, 90]) t += `<text x="${X(a)}" y="${H - 2}" text-anchor="middle">${a}°</text>`;
  t += `<text x="2" y="${Y(ymax / 1.05) + 4}">${Math.round(ymax / 1.05)}</text><text x="2" y="${Y(0) + 4}">0</text><text x="${pad + 4}" y="12">Nm an der Welle</text>`;
  if (nom) t += `<line x1="${pad}" y1="${Y(nom)}" x2="${W - 6}" y2="${Y(nom)}" class="zero" stroke-dasharray="4 3"/><text x="${W - 8}" y="${Y(nom) - 3}" text-anchor="end">Motor ${nom} Nm</text>`;
  t += `<polyline points="${pl('M')}" class="ln"/><polyline points="${pl('Mdown')}" class="ln" style="opacity:.45"/>`;
  const now = evalNow(ang);
  if (now && !now.slack && Number.isFinite(now.M)) t += `<circle cx="${X(ang)}" cy="${Y(now.M)}" r="4" class="mk"/>`;
  return `<svg viewBox="0 0 ${W} ${H}" class="fchart">${t}</svg>`;
}

function bedEl() { return sc.elements.find(e => e.kind === 'bed'); }
function evalNow(deg) { const e = bedEl(); return e && e.bed && e.bed.lift ? liftEval(e.bed.phys, e.bed.lift, deg) : null; }
function rateChart(crv, ang, req) {
  const W = 300, H = 130, pad = 34, fin = v => Number.isFinite(v) ? v : 0;
  const vals = crv.map(p => fin(p.rate)), ymax = Math.max(req * 1.5, 2, ...vals) * 1.05, ymin = Math.min(0, ...vals);
  const X = a => pad + (W - pad - 6) * a / 90, Y = v => H - 16 - (H - 28) * (v - ymin) / (ymax - ymin);
  let t = `<line x1="${pad}" y1="${Y(0)}" x2="${W - 6}" y2="${Y(0)}" class="zero"/><line x1="${pad}" y1="6" x2="${pad}" y2="${H - 16}" class="ax"/>`;
  for (const a of [0, 30, 60, 90]) t += `<text x="${X(a)}" y="${H - 2}" text-anchor="middle">${a}°</text>`;
  t += `<text x="2" y="${Y(ymax / 1.05) + 4}">${(ymax / 1.05).toFixed(1)}</text><text x="2" y="${Y(0) + 4}">0</text><text x="${pad + 4}" y="12">Seilweg je Grad (mm/°)</text>`;
  if (req > 0) t += `<rect x="${X(0)}" y="${Y(ymax / 1.05)}" width="${X(5) - X(0)}" height="${Y(ymin) - Y(ymax / 1.05)}" fill="#2563eb" opacity=".08"/><line x1="${pad}" y1="${Y(req)}" x2="${W - 6}" y2="${Y(req)}" class="zero" stroke-dasharray="4 3"/><text x="${W - 8}" y="${Y(req) - 3}" text-anchor="end">mind. ${req} mm/° (0–5°)</text>`;
  t += `<polyline points="${crv.map(p => `${X(p.a)},${Y(fin(p.rate))}`).join(' ')}" class="ln"/>`;
  const now = evalNow(ang); if (now) t += `<circle cx="${X(ang)}" cy="${Y(fin(now.rate))}" r="4" class="mk"/>`;
  return `<svg viewBox="0 0 ${W} ${H}" class="fchart">${t}</svg>`;
}
function liftFields() {
  const e = bedEl(); if (!e || !e.bed || !e.bed.lift) return '';
  const B = e.bed, R = B.lift, ang = +S.view.bedAngle || 0, now = evalNow(ang), L = S.bed.lift;
  const need = R.maxM * R.safety;
  return `<b class="info">Seile auf Rolladenwelle mit Rohrmotor</b>
    ${num('Sockel-/Podesthöhe (alle Korpusse)', 'plinthH', 5)}
    ${selF('Rolladenwelle liegt', 'bed.lift.mount', [['above', 'über dem Korpus (hinter der Zierleiste)'], ['inside', 'im Bettschrank ganz oben']])}
    ${selF('Motor', 'bed.lift.model', [['auto', `automatisch (${R.autoModel || 'keiner reicht'})`], ...Object.entries(ROLLER_MOTORS).map(([k, m]) => [k, `${k} – ${m.Nm} Nm, ${m.rpm} U/min, ${m.price.toFixed(2)} €`]), ['custom', 'eigener Motor (Werte unten)']])}
    ${L.model === 'custom' ? `${num('eigener Motor: Drehmoment (Nm)', 'bed.lift.customNm', 5)}${num('Drehzahl (U/min)', 'bed.lift.customRpm', 1)}${num('Endschalterbereich (U)', 'bed.lift.customTurns', 1)}` : ''}
    ${num('Sicherheitsfaktor Drehmoment', 'bed.lift.safety', 0.05)}${num('Seil Ø', 'bed.lift.ropeD', 1)}
    ${num('Wirkungsgrad je Umlenkrolle', 'bed.lift.eta', 0.01)}${num('Wirkungsgrad Wellenlager', 'bed.lift.etaB', 0.01)}
    ${num('Seilweg je Grad geschlossen mind. (mm/°) – zum Zuziehen/Verriegeln', 'bed.lift.minRate', 0.5)}
    ${num('Anschlag Bett: max. Überstand über die Zarge (Ausleger, mm)', 'bed.lift.bOver', 10)}
    ${chk('Seilanschläge automatisch optimieren', 'bed.lift.auto')}
    ${L.auto === false ? `<b class="info">Anschlag am Bettrahmen (Zarge außen)</b>${num('über Innenseite Bodenplatte (mm)', 'bed.lift.bY', 5)}${num('ab Achse entlang Bett (mm)', 'bed.lift.bZ', 10)}
    <b class="info">Umlenkpunkt am Korpus (Seitenwand innen / Welle)</b>${num('hinter Korpusvorderkante (mm)', 'bed.lift.pD', 5)}${num('über Boden (mm)', 'bed.lift.pZ', 10)}`
    : `<div class="addrow"><button class="mini" data-act="liftfix">Optimierte Anschläge übernehmen und selbst anpassen</button></div>`}
    ${forceChart(B.curve, ang, R.mot ? R.mot.Nm : 0)}
    <div class="info">Drehmoment an der Welle über den Klappwinkel – kräftig: zuziehen, blass: ablassen.</div>
    ${rateChart(B.curve, ang, R.minRateReq)}
    <div class="info">Seilweg je Grad Bettwinkel = wirksamer Hebel des Seils. Geschlossen (blaues Feld 0–5°) muss er groß genug sein, damit das Bett sicher zugezogen und verriegelt werden kann.</div>
    <div class="kv"><span>Bett gesamt / Schwerpunkt</span><b>${B.phys.mass.toFixed(0)} kg / ${Math.round(B.phys.Zc)} mm über Achse</b>
    <span>Anschlag Bett</span><b>${R.disp.bY} mm über Bodenplatte${R.disp.over > 0 ? ` (Ausleger ${R.disp.over} mm über der Zarge)` : ''}, ${R.disp.bZ} mm ab Achse</b>
    <span>Umlenkpunkt Korpus</span><b>${R.disp.pD} mm hinter VK, ${R.disp.pZ} mm über Boden${R.m ? ' (Rolle)' : ' (direkt auf die Welle)'}</b>
    <span>bei ${Math.round(ang)}°</span><b>${handText(now)}</b>
    <span>Drehmoment max. / mit Sicherheit</span><b class="${!R.mot || R.mot.Nm < need ? 'warn' : ''}">${R.maxM.toFixed(1)} / ${need.toFixed(1)} Nm${R.mot ? ` (Motor ${R.mot.Nm} Nm)` : ''}</b>
    <span>Seilkraft je Seite max.</span><b>${Math.round(R.maxT)} N</b>
    <span>Seilweg / Wellenumdrehungen</span><b class="${R.turns > R.maxTurns ? 'warn' : ''}">${Math.round(R.travel)} mm / ${R.turns.toFixed(1)} U (Endschalter ${R.maxTurns + 2} U)</b>
    <span>Seilweg je Grad geschlossen</span><b class="${R.minRate < R.minRateReq - 0.05 ? 'warn' : ''}">${R.rate0.toFixed(1)} mm/° (min. 0–5°: ${R.minRate.toFixed(1)})</b>
    <span>Hand: anschieben bis</span><b>${R.manual}°</b>
    <span>Fahrzeit auf/zu</span><b>${R.time ? Math.round(R.time) + ' s' : '–'}</b>
    <span>Platz über dem Korpus</span><b class="${R.mount === 'above' && sc.d.Ht < R.needAbove ? 'warn' : ''}">${Math.round(sc.d.Ht)} mm${R.mount === 'above' ? ` (Welle braucht ${Math.round(R.needAbove)} mm)` : ''}</b></div>
    <div class="info">Beide Seile wickeln einlagig direkt auf die Rolladenwelle (links und rechts neben dem Bettrahmen), der Rohrmotor steckt in der Welle; Motorlager und Gegenlager aus dem Rolladen-Standardprogramm. ${R.mount === 'above' ? 'Die Welle liegt auf dem Deckel hinter der Zierleiste, die Seile kommen durch Schlitze im Deckel über Umlenkrollen.' : 'Die Welle sitzt im Bettschrank direkt unter dem Deckel.'} Die Endschalter des Motors begrenzen den Weg, die Motorbremse hält das Bett in jeder Stellung.</div>`;
}

function bedFields() {
  const el = sc.elements.find(e => e.kind === 'bed');
  const bd = bedDims(S);
  return `${selF('Bettfront', 'bed.cladding', [['pax', 'PAX-Türen (50/25) in der Höhe gekürzt'], ['none', 'ohne Verkleidung']])}
    ${num('Spalt Front – Schrankseite', 'bed.sideGap', 0.5)}${chk('Seite zur Ecke bis Frontebene vorziehen', 'bed.flushCorner')}${chk('Seite am freien Ende bis Frontebene vorziehen', 'bed.flushEnd')}
    ${selF('Tiefe Bettzeile', 'bed.depthMode', [['min', `minimal für Bett (${bedMinDepth(S)} mm)`], ['run', 'frei (Zeilentiefe)']])}${num('Matratze Breite', 'bed.matW')}${num('Matratze Länge', 'bed.matL')}${num('Matratze Höhe', 'bed.matH')}${num('Luft um Matratze', 'bed.clear')}
    ${selF('Lattenrost', 'bed.rost', [['1x160', '1 × 160×200 (IKEA LURÖY)'], ['2x80', '2 × 80×200 (mit Mittelauflage)']])}${S.bed.rost === '1x160' ? chk('Mittelbalken SKORVA unter dem Rost', 'bed.midBeam') : ''}
    ${num('Lattenrost Höhe', 'bed.rostH')}${num('Luftspalt unter Rost', 'bed.airGap')}
    ${num('Rahmen Multiplex', 'bed.frameT')}${num('Zargenhöhe', 'bed.frameH')}${num('Bodenplatte/Front', 'bed.frontT')}
    ${num('Platz Zarge–Schrankseite (Lagerbock)', 'bed.mechClear')}
    <b class="info">Drehachse (massiver Rundstahl)</b>
    ${num('Achse Ø', 'bed.rodD')}${num('Achse hinter Korpusvorderkante', 'bed.axisInset')}
    ${chk('Achshöhe = Unterkante Fronten', 'bed.axisAuto')}${S.bed.axisAuto ? '' : num('Achshöhe über Boden', 'bed.pivotH')}
    ${num('Lattenrost höher setzen um', 'bed.raise', 5)}
    ${chk('Rückwand aussteifen (Riegel senkrecht + waagerecht)', 'bed.backStiff')}${S.bed.backStiff !== false ? num('Riegelbreite', 'bed.stiffW', 5) : ''}
    ${liftFields()}
    <b class="info">Lage Bettkasten (eingeklappt)</b>
    ${chk('Automatisch: Fußende bündig mit Frontoberkante', 'bed.shiftAuto')}${S.bed.shiftAuto === false ? num('Bettkasten nach oben verschieben', 'bed.frameShift', 5) : ''}
    ${num('Matratze kg', 'bed.matKg')}${num('Lattenrost kg (je)', 'bed.rostKg')}
    <div class="kv"><span>Rahmen außen</span><b>${r0(bd.foW)} × ${r0(bd.foL)}</b><span>Schrank außen breit</span><b>${r0(bd.outerW)}</b>
    ${el && el.bed ? `<span>Verschiebung Bettkasten</span><b>${r0(el.bed.shift)} mm (max. ${r0(el.bed.shiftMax)})</b><span>Front steht am Fußende frei über</span><b class="${el.bed.overhang > 50 ? 'warn' : ''}">${r0(el.bed.overhang)} mm</b><span>Achse über Boden / hinter Vorderkante</span><b>${r0(el.bed.axisZ)} / ${r0(el.bed.axisD)} mm</b><span>Bett ausgeklappt über Boden</span><b>${r0(el.bed.floorGap)} mm</b><span>Achse Länge / Gewicht</span><b>${r0(el.bed.rodL)} mm / ${el.bed.rodKg.toFixed(1)} kg</b><span>Liegehöhe</span><b>${r0(el.bed.lieH)} mm</b><span>Einklapptiefe</span><b>${r0(el.bed.closedDepth)} mm</b><span>Bettgewicht ca.</span><b>${r0(el.bed.kg)} kg</b>
    <span>Platz Zarge–Seite je Seite</span><b>${r0(el.bed.mech)} mm</b>${el.bedFronts ? `<span>Bettfronten</span><b>${el.bedFronts.map(r0).join(' / ')}</b>` : ''}
    <span>Ausladung</span><b>${r0(el.bed.openReach)} mm</b>${el.bed.passage !== undefined ? `<span>Durchgang offen</span><b>${r0(el.bed.passage)} mm</b>` : ''}` : ''}</div>
    <div class="info">Das Bett dreht auf der Stahlachse (fest in den Seitenwänden, Lagerböcke mit Gleitbuchsen am Bettrahmen). Hubhilfe: Seilzug mit Linearantrieb im Eckschrank (unten). Die Achse muss vor dem Schließen des Korpus mit dem Bett eingesetzt werden.</div>`;
}

// ---------------- Inspektor ----------------
function renderInspector() {
  const el = sel && sc.elements.find(e => e.id === sel);
  if (!el) { insp.innerHTML = `<h3>Auswahl</h3><div class="info">Korpus in einer Ansicht oder in der Liste links anklicken.</div>${legend()}`; return; }
  const f = findSec(el.id);
  let h = `<h3>${esc(el.label)}</h3>`;
  const ws = sc.warnings.filter(w => w.id === el.id);
  h += ws.map(w => `<div class="warn">⚠ ${esc(w.m)}</div>`).join('');
  if (el.kind === 'cornerL' || el.kind === 'cornerBlind' || el.kind === 'cornerNone') {
    const sd = el.id.endsWith('left') ? 'left' : 'right';
    h += cornerFields(sd).replace(/<div class="run"><h4>[^<]*<\/h4>/, '').replace(/<\/div>$/, '') + `<div class="info">Öffnung ab 1000 mm: 2 Türen. Was nicht durch Türen belegt ist, deckt die Eckblende in Frontfarbe ab.</div>`;
    h += `<div class="info">Eckkorpusse erhalten Eigenbau-Böden auf Bodenträgern. Die Türen sind PAX-Türen 50 cm an den Außenseiten angeschlagen.</div>`;
  } else if (el.kind === 'endclad') {
    const k = el.run;
    h += chk('Abschlusswange aktiv', `runs.${k}.endCladding`);
    h += `<div class="kv"><span>Tiefe gesamt (bis Frontebene)</span><b>${r0(el.D)} mm</b><span>Stücke von vorn</span><b>${el.pieces.join(' + ')} mm</b>${isFinite(el.joint) ? `<span>Fuge zur Nachbartür</span><b>${(Math.round(el.joint * 10) / 10)} mm</b>` : ''}${el.shim > 0.05 ? `<span>Distanz zur Seitenwand</span><b>${(Math.round(el.shim * 10) / 10)} mm</b>` : ''}</div>`;
    h += `<div class="info">Vorn eine ganze PAX-Tür, hinten der Zuschnitt. Höhe wie die übrigen Türen, Fuge 5 mm. Von innen durch die Seitenwand verschrauben.</div>`;
  } else if (el.kind === 'autofill') {
    h += `<div class="info">Automatische Passblende für den Rest der Zeile. Über „Ausrichtung“ links verschieben oder Korpus ergänzen.</div>`;
  } else if (f) {
    const sec = f.sec, p = `runs.${f.run}.sections.${f.i}`;
    if (sec.gap === undefined) sec.gap = 0;
    h += num(f.i === 0 ? 'Abstand zur Ecke / zum Zeilenanfang' : 'Abstand zum vorigen Element', `${p}.gap`, 1, 'min="0"');
    if (sec.type === 'filler') h += num('Breite', `${p}.w`);
    if (sec.type === 'bed') h += `<div class="info">Klappbett-Parameter links unter „Klappbett“.</div>${bedFields()}`;
    if (sec.type === 'pax' || sec.type === 'custom') {
      h += selF('Typ', `${p}.type`, [['pax', 'PAX-Raster (KOMPLEMENT passt)'], ['custom', 'Sonderbreite (Eigenbau-Innenleben)']]);
      h += selF('Werkstoff Korpus', `${p}.material`, [['mpx', 'Multiplex Birke'], ['oak', 'Eiche massiv (Einleger aus Eiche)']]);
      if (sec.type === 'pax') h += selF('Breite', `${p}.size`, [[50, '50 cm'], [75, '75 cm'], [100, '100 cm']]);
      else {
        h += chk('Breite füllt den Rest der Zeile', `${p}.fill`);
        if (!sec.fill) h += `<div class="f"><label>Außenbreite</label><input type="number" data-path="${p}.outer" data-outer="1" value="${r0(el.u1 - el.u0)}"></div>` + num('Innenbreite', `${p}.innerW`);
        else h += `<div class="kv"><span>Breite (aus Rest)</span><b>${r0(el.u1 - el.u0)} außen / ${r0(sec.innerW)} innen</b></div>`;
      }
      h += chk('Türen', `${p}.doors`);
      if (sec.doors && el.doorLayout.length % 2 === 1 && !(sec.type === 'pax' && sec.size === 100)) h += selF(sec.size === 75 ? '50er Tür' : 'Anschlag', `${p}.hinge`, [['L', 'links'], ['R', 'rechts']]);
      if (sec.type === 'custom') {
        if (sec.doors && el.noDoorReason) h += `<div class="note">Keine Tür: ${esc(el.noDoorReason)}. Türen gibt es nur in Originalbreite (50 / 25 cm).</div>`;
        h += `<div class="addrow"><button class="mini" data-act="grid" data-id="${sec.id}" data-step="500">Breite auf 50er-Raster (${Math.max(500, Math.round((el.u1 - el.u0) / 500) * 500)})</button><button class="mini" data-act="grid" data-id="${sec.id}" data-step="250">auf 25er-Raster (${Math.max(250, Math.round((el.u1 - el.u0) / 250) * 250)})</button></div>`;
      }
      const inner = el.inner, d = sc.d;
      h += `<div class="kv"><span>Außen</span><b>${r0(el.u1 - el.u0)} × ${el.D}</b><span>Innen B × H</span><b>${r0(inner.u1 - inner.u0)} × ${r0(inner.z1 - inner.z0)}</b><span>Nutzbare Tiefe</span><b>${r0(inner.d1 - inner.d0)}</b><span>Lochreihen</span><b>${S.pax.hole.front} / ${rearRow(S, el.D)}</b></div>`;
      h += `<h3>Inneneinrichtung</h3><div class="presets">${Object.entries(PRESETS).map(([k, v]) => `<button class="mini" data-act="preset" data-id="${sec.id}" data-p="${k}">${v}</button>`).join('')}</div>`;
      const hz = holeZs(S, d);
      const hasDiv = sec.items.some(i => i.type === 'divider');
      const allowed = Object.entries(INTERIOR).filter(([k, v]) => sec.type === 'pax' ? true : v.own);
      h += '<div class="items">';
      sec.items.map((it, j) => [it, j]).sort((a, b) => b[0].n - a[0].n).forEach(([it, j]) => {
        const ip = `${p}.items.${j}`, cat = INTERIOR[it.type];
        const z = hz[it.n] ?? (S.pax.hole.start + it.n * S.pax.hole.pitch);
        h += `<div class="it"><select data-path="${ip}.type">${allowed.map(([k, v]) => `<option value="${k}" ${k === it.type ? 'selected' : ''}>${esc(v.short)}</option>`).join('')}</select>
          <button class="mini" data-act="delitem" data-id="${sec.id}" data-j="${j}">✕</button>
          <div class="row">Loch <button class="mini" data-act="n" data-id="${sec.id}" data-j="${j}" data-dn="-1">−</button><input type="number" data-path="${ip}.n" value="${it.n}" min="0" max="${hz.length - 1}"><button class="mini" data-act="n" data-id="${sec.id}" data-j="${j}" data-dn="1">+</button>
          ${r0(z)} mm · ab Boden ${r0(d.intZ0 + z)}${hasDiv && it.type !== 'divider' ? `<select data-path="${ip}.side" style="width:auto"><option value="full" ${it.side === 'full' ? 'selected' : ''}>ganz</option><option value="left" ${it.side === 'left' ? 'selected' : ''}>links</option><option value="right" ${it.side === 'right' ? 'selected' : ''}>rechts</option></select>` : ''}</div>
          ${cat && cat.hang ? `<div class="row">Hängeraum ca. ${cat.hang} mm</div>` : ''}</div>`;
      });
      h += `</div><div class="addrow"><select id="additem">${allowed.map(([k, v]) => `<option value="${k}">${esc(v.short)}</option>`).join('')}</select><button class="pri" data-act="additem" data-id="${sec.id}">Hinzufügen</button></div>`;
      h += `<div class="info">Positionen rasten im ${S.pax.hole.pitch}-mm-Lochraster. Höhe = Unterkante des Elements über der Oberkante des Korpusbodens.</div>`;
    }
  }
  insp.innerHTML = h + legend();
}
function legend() {
  return `<div class="note">Startwerte für die PAX-Maße und das Lochraster sind Annahmen (siehe links „PAX-Maße“). Vor dem Bohren am Original messen.</div>`;
}

// ---------------- Ansichten ----------------
function renderToolbar() {
  if (tab === 'front') tb.innerHTML = `<button data-act="fmode" data-m="doors" class="${S.view.frontMode === 'doors' ? 'on' : ''}">Mit Türen</button><button data-act="fmode" data-m="inside" class="${S.view.frontMode !== 'doors' ? 'on' : ''}">Innenansicht</button><button data-act="zreset">Zoom zurücksetzen</button><span class="info">Mausrad: Zoom · Ziehen: verschieben · Klick: auswählen</span>`;
  else if (tab === 'top') tb.innerHTML = `<label>Schnitthöhe <input type="number" data-path="view.cutZ" value="${S.view.cutZ}" style="width:90px"> mm</label><button data-act="zreset">Zoom zurücksetzen</button><span class="info">Gestrichelt: Türschwenkbereiche und ausgeklapptes Bett</span>`;
  else if (tab === '3d') tb.innerHTML = `<button data-act="doors3d" class="${doorsOpen ? 'on' : ''}">Türen ${doorsOpen ? 'schließen' : 'öffnen'}</button><button data-act="bed3d" class="${(+S.view.bedAngle || 0) > 45 ? 'on' : ''}">Bett ${(+S.view.bedAngle || 0) > 45 ? 'einklappen' : 'ausklappen'}</button><button data-act="room3d">Raum ein/aus</button><button data-act="hidedoors">Türen ein/aus</button><button data-act="cat3d" class="${v3d && v3d.catColors ? 'on' : ''}">Bauteilfarben</button>`;
  else if (tab === 'sec') {
    const el = secElement(), [lo, hi, def] = sectionRange(S, el, secType);
    const pos = secPos ?? def;
    tb.innerHTML = `<label>Element <select id="secel">${secElements().map(e => `<option value="${e.id}" ${e.id === el.id ? 'selected' : ''}>${esc(e.label)}</option>`).join('')}</select></label>
      <label>Schnitt <select id="sectype"><option value="quer" ${secType === 'quer' ? 'selected' : ''}>Querschnitt (Tiefe)</option><option value="laengs" ${secType === 'laengs' ? 'selected' : ''}>Längsschnitt (Breite)</option><option value="horiz" ${secType === 'horiz' ? 'selected' : ''}>Horizontalschnitt</option></select></label>
      <label>Lage <input id="secpos" type="range" min="${lo}" max="${hi}" step="1" value="${pos}" style="width:180px"><input id="secposn" type="number" value="${Math.round(pos)}" style="width:80px"> mm</label>
      <button data-act="zreset">Zoom zurücksetzen</button>`;
  }
  else if (tab === 'drill') tb.innerHTML = `<label>Seitenwand <select id="drillsel">${drills.map((d, i) => `<option value="${i}" ${i === drillSel ? 'selected' : ''}>${esc(d.label)} – ${d.side === 'L' ? 'linke' : 'rechte'} Seite</option>`).join('')}</select></label><button data-act="zreset">Zoom zurücksetzen</button><button data-act="csv" data-what="drill">CSV</button>`;
  else if (tab === 'print') tb.innerHTML = `<button data-act="print">Drucken / als PDF speichern</button><span class="info">Schwarz-weiß · Querformat A4 empfohlen · Teilenummern: Elementcode – laufende Nr.</span>`;
  else if (tab === 'plan') tb.innerHTML = `<label>Platte <input type="number" data-path="cut.sheetW" value="${S.cut.sheetW}" style="width:70px"> × <input type="number" data-path="cut.sheetH" value="${S.cut.sheetH}" style="width:70px"> mm</label><label>Eiche <input type="number" data-path="cut.oakW" value="${S.cut.oakW}" style="width:70px"> × <input type="number" data-path="cut.oakH" value="${S.cut.oakH}" style="width:60px"> mm</label><label>Sägefuge <input type="number" data-path="cut.kerf" value="${S.cut.kerf}" style="width:55px"> mm</label><label><input type="checkbox" data-path="cut.rotate" ${S.cut.rotate ? 'checked' : ''}> Teile drehen (ohne Maserrichtung)</label><button data-act="print">Drucken</button>`;
  else tb.innerHTML = `<button data-act="csv" data-what="cut">Zuschnitt CSV</button><button data-act="csv" data-what="shop">Einkauf CSV</button><button data-act="print">Drucken</button>`;
  if (['front', 'top', '3d', 'sec'].includes(tab) && sc.beds.length) {
    const a = +S.view.bedAngle || 0;
    tb.insertAdjacentHTML('beforeend', `<label class="bedang">Bett-Klappwinkel <input id="bedang" type="range" min="0" max="90" step="1" value="${a}" style="width:160px"><b id="bedangv">${a}°</b></label><span class="info" id="handf">Hand: ${handText(evalNow(a))}</span>`);
  }
}

// Klappwinkel: 3D sofort, 2D/Schnitte neu berechnen (gedrosselt)
let angPending = null, angFinal = false;
function setBedAngle(v, final) {
  S.view.bedAngle = Math.max(0, Math.min(90, v));
  const lab = $('#bedangv'); if (lab) lab.textContent = `${Math.round(S.view.bedAngle)}°`;
  const hf = $('#handf'); if (hf) hf.textContent = `Hand: ${handText(evalNow(S.view.bedAngle))}`;
  if (v3d) v3d.setBedAngle(S.view.bedAngle);
  if (tab === '3d' && !final) return;
  angFinal = angFinal || final;
  if (angPending) return;
  angPending = requestAnimationFrame(() => {
    angPending = null;
    const final = angFinal; angFinal = false;
    sc = buildScene(S); drills = drillData(sc, S); saveLocal(S);
    if (tab !== '3d') renderView();
    if (final) renderInspector();
  });
}

function renderView() {
  view3d.hidden = tab !== '3d'; view.hidden = tab === '3d';
  view.classList.toggle('doc', tab === 'lists' || tab === 'drill' || tab === 'plan' || tab === 'print');
  view.classList.toggle('sec', tab === 'sec');
  if (tab === 'front') { view.innerHTML = renderFront(S, sc, sel, S.view.frontMode); zoom.cur = panZoom(view.querySelector('svg'), zoom.front); }
  else if (tab === 'top') { view.innerHTML = renderTop(S, sc, sel, S.view.cutZ); zoom.cur = panZoom(view.querySelector('svg'), zoom.top); }
  else if (tab === '3d') {
    if (!v3d) { view3d.innerHTML = ''; v3d = new View3D(view3d, id => { sel = id; renderAll(false); }); }
    v3d.update(S, sc, sel); v3d.setDoors(doorsOpen); v3d.setBedAngle(+S.view.bedAngle || 0);
  } else if (tab === 'drill') renderDrillTab();
  else if (tab === 'sec') {
    const el = secElement(); if (!el) { view.innerHTML = '<p>Kein Element.</p>'; return; }
    const key = `${el.id}|${secType}`;
    if (key !== secKey) { secKey = key; secPos = null; zoom.sec = {}; }
    const [, , def] = sectionRange(S, el, secType);
    const r = renderSection(S, sc, el, secType, secPos ?? def);
    view.innerHTML = `<div class="secwrap"><div class="seclegend">${r.legend}<span class="info">Maßketten für das gewählte Element · andere Elemente blass · Mauszeiger auf ein Bauteil zeigt Name und Maße</span></div>${r.svg}</div>`;
    zoom.cur = panZoom(view.querySelector('svg'), zoom.sec);
  }
  else if (tab === 'plan') renderPlan();
  else if (tab === 'print') renderPrint();
  else renderLists();
}

function secElements() { return sc.elements.filter(e => !e.alias && sc.boxes.some(b => b.elemId === e.id)); }
function secElement() { const L = secElements(); return L.find(e => e.id === sel) || L.find(e => e.kind === 'pax') || L[0]; }

function renderDrillTab() {
  if (!drills.length) { view.innerHTML = '<p>Keine Korpusse.</p>'; return; }
  if (drillSel >= drills.length) drillSel = 0;
  const dr = drills[drillSel];
  const off = dr.plates.filter(p => !p.onGrid);
  view.innerHTML = `<div style="display:grid;grid-template-columns:minmax(260px,1fr) minmax(260px,420px);gap:16px;height:100%">
    <div style="min-height:420px">${renderDrill(S, dr)}</div>
    <div><h3>${esc(dr.label)} – ${dr.side === 'L' ? 'linke' : 'rechte'} Seite (Innenseite)</h3>
    <div class="kv"><span>Seitenwand</span><b>${r0(dr.H)} × ${dr.D} × ${S.mat.t}</b><span>Unterkante über Boden</span><b>${r0(dr.zBase)}</b>
    <span>Nut ab Hinterkante</span><b>${S.mat.grooveInset} (B ${S.mat.backT + 0.5}, T ${S.mat.grooveDepth})</b>
    ${dr.xs.length ? `<span>Lochreihen ab Vorderkante</span><b>${dr.xs.join(' / ')}</b><span>Löcher je Reihe</span><b>${dr.zs.length} × Ø${S.pax.hole.d}, ${S.pax.hole.depth} tief</b><span>1. Loch ab UK Seite</span><b>${r0(dr.zs[0])}</b><span>Raster</span><b>${S.pax.hole.pitch}</b>` : '<span>Lochreihen</span><b>keine (Eigenbau-Böden: nach Bedarf)</b>'}</div>
    <h3>Scharnier-Montageplatten</h3>
    ${dr.plates.length ? `<table><tr><th>Topfmitte ab UK</th><th>Schrauben</th><th>Raster</th></tr>${dr.plates.map(p => `<tr><td class="n">${r0(p.zc)}</td><td class="n">${r0(p.a)} / ${r0(p.b)}</td><td>${p.onGrid ? '<span class="ok">auf Raster</span>' : '<span class="warn">eigene Bohrung</span>'}</td></tr>`).join('')}</table>` : '<div class="info">Keine Scharniere auf dieser Seite.</div>'}
    ${off.length ? '<div class="note">Rot markierte Montageplatten liegen nicht im Lochraster. Topfbohrungen an der gekauften Tür messen und „Scharnier ab Türkante“ oder „1. Loch über Boden“ anpassen.</div>' : ''}
    ${dr.zs.length ? `<details><summary>Alle Lochhöhen (ab UK Seitenwand)</summary><div class="info">${dr.zs.map(r0).join(', ')}</div></details>` : ''}
    <div class="note">Nur die Innenseite bohren, nicht durchbohren. Löcher mit Lochreihen-Bohrschablone (System 32) setzen.</div></div></div>`;
  zoom.cur = panZoom(view.querySelector('svg'), zoom.drill);
}

function renderPlan() {
  const eur = v => v.toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
  let h = `<h3>Fronten-Zuschnitt (Zierleiste, Wangen-Reststücke)</h3>
    <div class="info">Jedes Stück liegt an einer Original-Längskante der Tür (dicke Linie): Zierleisten mit der Originalkante nach unten, Wangen-Reststücke mit der Originalkante zur Fuge. Sägefuge ${fplan.kerf} mm. Zuerst werden Türen genutzt, die ohnehin zugeschnitten werden.</div>`;
  if (!fplan.stocks.length) h += '<p class="info">Keine zugeschnittenen Fronten nötig.</p>';
  else h += `<div class="kv" style="max-width:460px"><span>Türen für Zuschnitt</span><b>${fplan.stocks.map(x => x.nom).join(' + ')} → ${fplan.stocks.length} Stück · ${eur(fplan.stocks.reduce((a, x) => a + x.price, 0))}</b></div>${renderFrontPlan(S, fplan)}
    <table><tr><th>Tür</th><th>Kante</th><th>Stück</th><th>L × B</th></tr>${fplan.stocks.flatMap((st, i) => st.lanes.flatMap((ln, k) => ln.items.map(it => `<tr><td>${i + 1} (PAX ${st.nom})</td><td>${k ? 'unten' : 'oben'}</td><td>${esc(it.label)}</td><td class="n">${Math.round(it.L)} × ${Math.round(it.w)}</td></tr>`))).join('')}</table>`;
  if (fplan.tooLong.length) h += `<div class="warn">Zu lang für eine Tür: ${fplan.tooLong.map(x => esc(x.label)).join(', ')}</div>`;
  h += `<h3>Plattenzuschnitt Multiplex / Rückwand</h3><div class="info">Optimiert (MaxRects, kleinster Restabstand), Sägefuge ${S.cut.kerf} mm${S.cut.rotate ? ', Teile gedreht wo günstiger' : ''}. Mauszeiger auf ein Teil zeigt den Namen.</div>`;
  for (const g of splan) {
    const area = g.sheets.reduce((a, sh) => a + sh.items.reduce((b, it) => b + it.w * it.h, 0), 0) / 1e6;
    h += `<h3>${esc(g.mat)} ${g.t} mm – ${g.sheets.length} Platte(n) ${g.SW}×${g.SH}, Teilefläche ${area.toFixed(2)} m², Ausnutzung ${Math.round(area / (g.sheets.length * g.SW * g.SH / 1e6) * 100)} %</h3>`;
    if (g.split.length) h += `<div class="note">Größer als die Platte, daher geteilt: ${g.split.map(p => `${esc(p.name)} ${Math.round(p.w)}×${Math.round(p.h)} → ${p.n} Teile`).join('; ')}. Stoß auf Leiste/Mittelsteg setzen oder größere Platten verwenden.</div>`;
    h += `<div class="cp-grid">${g.sheets.map((sh, i) => renderSheet(g, sh, i)).join('')}</div>`;
  }
  view.innerHTML = h;
}

// ---------------- Druckansicht (schwarz-weiß, Werkstatt) ----------------
function renderPrint() {
  const d = sc.d, dfmt = new Date().toLocaleDateString('de-DE');
  const vb = svg => svg.replace(/data-vb="([^"]+)"/, (m, v) => `viewBox="${v}" preserveAspectRatio="xMidYMid meet"`);
  const els = sc.elements.filter(e => !e.alias && ['pax', 'custom', 'bed', 'cornerL', 'cornerBlind'].includes(e.kind));
  const codeOf = id => (sc.parts.find(p => p.elemId === id) || {}).code || '';
  const cl = cutList(sc);
  // Lage auf den Platten
  const where = {};
  for (const g of splan) g.sheets.forEach((sh, i) => sh.items.forEach(it => { if (it.pn) { const k = it.pn.replace(/[a-z]$/, ''); (where[k] = where[k] || []).push(`${g.mat.replace('Multiplex Birke', 'MPX')} ${g.t}: Platte ${i + 1}`); } }));
  const rowOf = {};
  for (const r of cl.rows) r.pns.forEach(pn => { rowOf[pn] = r; });
  let h = `<div class="pr-doc bw">`;
  // 1) Übersicht + Nummernsystem
  h += `<section class="pr-page"><h1>Werkstattplan Schrank</h1><div class="pr-sub">Stand ${dfmt} · Planer v54 · Maße in mm</div>
    <h2>Nummernsystem</h2>
    <p><b>Teilenummer = Elementcode – laufende Nummer</b>, z. B. <b>H1-03</b> = Teil 3 von Element H1. Elementcodes: <b>H</b> Hauptwand, <b>L</b>/<b>R</b> Flanke links/rechts (von links gezählt), <b>EL</b>/<b>ER</b> Ecke links/rechts. Gleiche Teile eines Elements sind nach Lage unterschieden (links/rechts, unten/oben). Geteilte Teile: Zusatz a/b. Fronten-Zuschnitte: <b>Z</b> Zierleiste, <b>W</b> Wange. Nummer mit Bleistift auf jedes Teil schreiben – auf die nicht sichtbare Seite.</p>
    <table class="pr-t"><tr><th>Code</th><th>Element</th><th>Breite × Tiefe × Höhe</th><th>Teile</th></tr>${els.map(e => { const ps = sc.parts.filter(p => p.elemId === e.id); return `<tr><td><b>${esc(codeOf(e.id))}</b></td><td>${esc(e.label)}</td><td>${Math.round(e.u1 - e.u0)} × ${e.D} × ${Math.round(d.Htot)}</td><td>${ps.length ? `${ps[0].pn} … ${ps[ps.length - 1].pn}` : '–'}</td></tr>`; }).join('')}</table>
    <div class="pr-fig">${vb(renderFront(S, sc, null, 'inside'))}</div></section>`;
  // 2) Teileliste
  h += `<section class="pr-page"><h2>Teileliste (Zuschnitt)</h2><table class="pr-t pr-small"><tr><th>Nr.</th><th>Teil</th><th>Länge</th><th>Breite</th><th>Stärke</th><th>Material</th><th>Platte</th><th>✓</th></tr>`;
  for (const e of els) {
    const ps = sc.parts.filter(p => p.elemId === e.id);
    if (!ps.length) continue;
    h += `<tr class="pr-grp"><td colspan="8">${esc(codeOf(e.id))} – ${esc(e.label)}</td></tr>`;
    for (const p of ps) { const r = rowOf[p.pn] || {}; h += `<tr><td><b>${p.pn}</b></td><td>${esc(p.name)}${r.notch ? ` <small>(L-Form, Ausschnitt ${r.notch.len}×${r.notch.w})</small>` : ''}</td><td class="n">${r.L ?? ''}</td><td class="n">${r.W ?? ''}</td><td class="n">${r.t ?? ''}</td><td>${esc(r.mat || '')}</td><td>${esc((where[p.pn] || []).join(', '))}</td><td class="pr-chk"></td></tr>`; }
  }
  const fd = sc.frontDemands || [];
  if (fd.length) {
    h += `<tr class="pr-grp"><td colspan="8">Fronten-Zuschnitt aus PAX-Türen</td></tr>`;
    for (const f of fd) { const st = fplan.stocks.findIndex(x => x.lanes.some(l => l.items.some(i => i.pn === f.pn))); h += `<tr><td><b>${f.pn}</b></td><td>${esc(f.label)}</td><td class="n">${Math.round(f.L)}</td><td class="n">${Math.round(f.w)}</td><td class="n">${M_doorT()}</td><td>PAX-Tür</td><td>${st >= 0 ? `Tür ${st + 1}` : ''}</td><td class="pr-chk"></td></tr>`; }
  }
  h += `</table></section>`;
  // 3) Plattenzuschnitt
  h += `<section class="pr-page"><h2>Plattenzuschnitt</h2><div class="pr-sub">Sägefuge ${S.cut.kerf} mm${S.cut.rotate ? ', Teile gedreht wo günstiger' : ''}. Nummern siehe Teileliste.</div>`;
  for (const g of splan) {
    h += `<h3>${esc(g.mat)} ${g.t} mm – ${g.sheets.length} Platte(n) ${g.SW} × ${g.SH}</h3>`;
    if (g.split.length) h += `<div class="pr-sub">Geteilt (größer als Platte): ${g.split.map(p => `${esc(p.pn || p.name)} ${Math.round(p.w)}×${Math.round(p.h)} → ${p.n} Teile`).join('; ')}</div>`;
    h += `<div class="pr-sheets">${g.sheets.map((sh, i) => renderSheet(g, sh, i)).join('')}</div>`;
  }
  if (fplan.stocks.length) h += `<h3>Fronten-Zuschnitt (PAX-Türen)</h3><div class="pr-sub">Dicke Linie = Original-Längskante der Tür.</div>${renderFrontPlan(S, fplan)}`;
  h += `</section>`;
  // 4) Schnitte je Element mit Bemaßung
  for (const e of els) {
    h += `<section class="pr-page"><h2>${esc(codeOf(e.id))} – ${esc(e.label)}</h2>`;
    const sec = type => { const pos = type === 'horiz' ? 1000 : sectionRange(S, e, type)[2]; try { return `<div class="pr-fig pr-sec">${vb(renderSection(S, sc, e, type, pos).svg)}</div>`; } catch (err) { return `<div class="warn">${type}: ${esc(err.message)}</div>`; } };
    h += `<div class="pr-secrow">${sec('quer')}${sec('horiz')}</div>${sec('laengs')}`;
    h += `</section>`;
  }
  view.innerHTML = h + '</div>';
}
function M_doorT() { return S.mat.doorT; }

function renderLists() {
  const cl = cutList(sc), sl = shopList(sc, S, fplan, splan);
  const eur = v => v.toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
  const total = sl.reduce((a, x) => a + (x.sum || 0), 0), missing = sl.filter(x => x.sum === null).length;
  const pc = promoCalc(sl, S);
  const dfmt = d => d ? d.split('-').reverse().join('.') : '';
  let h = `<h3>Einkaufsliste</h3>
    <div class="kv" style="max-width:560px"><span>Summe (eingetragene Preise)</span><b>${eur(total)}</b>${missing ? `<span>Positionen ohne Preis</span><b class="warn">${missing}</b>` : ''}
    ${pc ? `<span>${esc(pc.name)}: ${pc.off} € je volle ${pc.per} € PAX/KOMPLEMENT (${dfmt(pc.from)}–${dfmt(pc.to)})</span><b class="${pc.valid ? '' : 'warn'}">${pc.valid ? '' : 'abgelaufen/nicht gültig · '}Aktionswert ${eur(pc.eligible)}</b>
    <span>Ersparnis</span><b>−${eur(pc.discount)}</b><span>noch bis zur nächsten Stufe (−${pc.nextOff} €)</span><b>${eur(pc.toNext)}</b>
    <span>Summe nach Aktion</span><b>${eur(total - (pc.valid ? pc.discount : 0))}</b>` : ''}
    <span>Tür 50 mit Scharnieren</span><b><input type="number" data-path="prices.door" value="${S.prices.door}" style="width:80px"> €</b>
    <span>Tür 50 ohne Scharniere</span><b><input type="number" data-path="prices.doorBare" value="${S.prices.doorBare ?? ''}" style="width:80px"> €</b>
    <span>Tür 25 mit Scharnieren</span><b><input type="number" data-path="prices.door25" value="${S.prices.door25 ?? ''}" style="width:80px"> €</b>
    <span>Tür 25 ohne Scharniere</span><b><input type="number" data-path="prices.door25Bare" value="${S.prices.door25Bare ?? ''}" style="width:80px"> €</b>
    <span>Aktion berücksichtigen</span><b><input type="checkbox" data-path="promo.on" ${S.promo && S.promo.on ? 'checked' : ''}></b></div>
    <div class="info">★ = Aktionsartikel (PAX-Fronten, KOMPLEMENT)</div>
    <table><tr><th>Anz.</th><th>Artikel</th><th>Art.-Nr.</th><th>Einzelpreis €</th><th>Summe</th><th>Hinweis</th></tr>${sl.map(x => `<tr><td class="n">${x.qty}</td><td>${x.promo ? '★ ' : ''}${esc(x.name)}</td><td>${x.artKey ? `<input type="text" data-path="prices.arts.${esc(x.artKey)}" value="${esc(x.art)}" placeholder="Art.-Nr." style="width:100px">` : esc(x.art)}</td><td class="n">${x.fixed ? (x.unit ? eur(x.unit) : '–') : `<input type="number" step="0.01" min="0" data-price="${esc(x.pkey)}" value="${x.unit ?? ''}" placeholder="Preis" style="width:90px">`}</td><td class="n">${x.sum !== null ? eur(x.sum) : ''}</td><td>${esc(x.note || '')}</td></tr>`).join('')}</table>
    <div class="note">Front-Preis gilt für alle PAX-Türen (50/25) inkl. Scharnier, auch für Türen, die zugeschnitten werden. Andere Preise trägst du einmal ein, sie werden gespeichert. Artikelnummern aus der IKEA-Kaufhilfe 10/2026.</div>
    <h3>Zuschnittliste Multiplex / Rückwand</h3><div class="info">Maße in mm, L × B. Plattenbedarf siehe Reiter „Schnittplan“.</div>
    <table><tr><th>Anz.</th><th>Teile-Nr.</th><th>Teil</th><th>Werkstoff</th><th>L</th><th>B</th><th>Stärke</th></tr>${cl.rows.map(x => `<tr><td class="n">${x.qty}</td><td style="white-space:nowrap"><b>${esc((x.pns || []).join(', '))}</b></td><td>${esc(x.name)}</td><td>${esc(x.mat)}</td><td class="n">${x.L}</td><td class="n">${x.W}</td><td class="n">${x.t}</td></tr>`).join('')}</table>`;
  view.innerHTML = h;
}

function renderAll(rebuild = true) {
  if (rebuild) { normalize(S); sc = buildScene(S); drills = drillData(sc, S); fplan = frontPlan(S, sc); splan = sheetPlan(S, sc); saveLocal(S); }
  renderSide(); renderInspector(); renderToolbar(); renderView();
  restoreAnchor();
}

// ---- Bedienposition halten: das bediente Feld bleibt nach dem Neuaufbau an derselben Bildschirmstelle ----
let anchor = null;
function anchorSel(el) {
  const ds = el.dataset, q = v => `"${String(v).replace(/["\\]/g, '\\$&')}"`;
  if (ds.path) return `[data-path=${q(ds.path)}]`;
  if (ds.price !== undefined) return `[data-price=${q(ds.price)}]`;
  if (ds.act) { let s = `[data-act=${q(ds.act)}]`; for (const k of ['id', 'run', 'type', 'size', 'p', 'j', 'dn', 'side', 'step', 'm', 'what']) if (ds[k] !== undefined) s += `[data-${k}=${q(ds[k])}]`; return s; }
  if (el.id) return '#' + el.id;
  return null;
}
function setAnchor(el) {
  if (!el || !el.getBoundingClientRect) return;
  const box = el.closest('#side') ? 'side' : el.closest('#insp') ? 'insp' : null;
  const sel = box && anchorSel(el);
  anchor = sel ? { box, sel, top: el.getBoundingClientRect().top, focus: document.activeElement === el && el.matches('input, select') } : null;
}
function restoreAnchor() {
  if (!anchor) return;
  const a = anchor; anchor = null;
  const box = document.getElementById(a.box), el = box && box.querySelector(a.sel);
  if (!el) return;
  const d = el.getBoundingClientRect().top - a.top;
  if (Math.abs(d) > 0.5) {
    if (box.scrollHeight > box.clientHeight + 1 && getComputedStyle(box).overflowY !== 'visible') box.scrollTop += d;
    else window.scrollBy(0, d);
  }
  if (a.focus) { try { el.focus({ preventScroll: true }); } catch (_) { /* ignore */ } }
}

// ---------------- Ereignisse ----------------
function onChange(e) {
  const t = e.target;
  setAnchor(t);
  if (t.id === 'drillsel') { drillSel = +t.value; renderView(); return; }
  if (t.id === 'secel') { sel = t.value; renderAll(false); return; }
  if (t.id === 'bedang') { setBedAngle(+t.value, true); return; }
  if (t.id === 'sectype') { secType = t.value; secKey = ''; renderView(); renderToolbar(); return; }
  if (t.id === 'secpos' || t.id === 'secposn') { secPos = +t.value; renderView(); renderToolbar(); return; }
  if (t.dataset.price !== undefined) {
    S.prices.items = S.prices.items || {};
    if (t.value === '') delete S.prices.items[t.dataset.price]; else S.prices.items[t.dataset.price] = parseFloat(t.value);
    saveLocal(S); renderView(); return;
  }
  const path = t.dataset.path; if (!path) return;
  if (t.type === 'number' && t.value === '' && path.startsWith('prices.')) { delete S.prices[path.slice(7)]; fplan = frontPlan(S, sc); saveLocal(S); renderView(); return; }
  let v = t.type === 'checkbox' ? t.checked : t.value;
  const old = getP(path);
  if (t.type === 'number' || typeof old === 'number' || (t.tagName === 'SELECT' && typeof old !== 'string' && /^-?\d+(\.\d+)?$/.test(v))) { v = parseFloat(v); if (!isFinite(v)) return; }
  if (t.dataset.outer) { applyOuter(path, v); renderAll(); return; }
  setP(path, v);
    if (path.endsWith('.type') && path.includes('.sections.') && !path.includes('.items.')) {
    const sec = getP(path.replace(/\.type$/, ''));
    if (v === 'custom' && !sec.innerW) sec.innerW = S.pax.innerW[sec.size || 50];
    if (v === 'pax' && !sec.size) sec.size = 50;
    if (v === 'custom') sec.items = sec.items.filter(i => INTERIOR[i.type].own);
  }
  if (path.startsWith('view.')) { saveLocal(S); renderView(); return; }
  if (path.startsWith('cut.') || path.startsWith('prices.')) { fplan = frontPlan(S, sc); splan = sheetPlan(S, sc); saveLocal(S); renderView(); return; }
  renderAll();
}
document.addEventListener('change', onChange);

// Außenbreite einer Sonder-/Blendensektion setzen
function applyOuter(path, v) {
  const sec = getP(path.replace(/\.outer$/, ''));
  if (sec.type === 'custom') sec.innerW = Math.max(20, v - 2 * S.mat.t);
  else if (sec.type === 'filler') sec.w = Math.max(1, v);
}
// Live-Aktualisierung beim Tippen in Zahlenfeldern
let liveT = null;
document.addEventListener('input', e => {
  const t = e.target;
  if (t.id === 'bedang') { setBedAngle(+t.value, false); return; }
  if (t.id === 'secpos') { secPos = +t.value; const n = $('#secposn'); if (n) n.value = Math.round(secPos); renderView(); return; }
  if (t.type !== 'number' || !t.dataset.path || t.dataset.path.startsWith('view.')) return;
  const v = parseFloat(t.value); if (!isFinite(v)) return;
  clearTimeout(liveT);
  liveT = setTimeout(() => {
    if (t.dataset.outer) applyOuter(t.dataset.path, v); else setP(t.dataset.path, v);
    normalize(S); sc = buildScene(S); drills = drillData(sc, S); saveLocal(S); renderView();
  }, 250);
});

document.addEventListener('click', e => {
  if (e.target.matches('input, select, option')) {
    const row = e.target.closest('.sec[data-id], .glied[data-id]');
    if (row && sel !== row.dataset.id) {
      sel = row.dataset.id;
      side.querySelectorAll('.sec, .glied').forEach(x => x.classList.toggle('sel', x === row));
      renderInspector(); renderView();
    }
    return;
  }
  const b = e.target.closest('[data-act],[data-tab]');
  const svg = e.target.closest('svg.draw');
  if (svg && svg.dataset.dragged) return;
  if (!b) {
    const hit = e.target.closest('svg [data-id]');
    if (hit) { sel = hit.dataset.id; renderAll(false); }
    return;
  }
  if (b.dataset.tab) {
    tab = b.dataset.tab;
    document.querySelectorAll('#tabs button').forEach(x => x.classList.toggle('on', x === b));
    renderToolbar(); renderView(); return;
  }
  setAnchor(b);
  const a = b.dataset.act, id = b.dataset.id;
  const f = id ? findSec(id) : null;
  switch (a) {
    case 'select': sel = id; renderAll(false); return;
    case 'add': {
      const run = S.runs[b.dataset.run];
      const sec = { id: uid(), type: b.dataset.type };
      if (sec.type === 'pax') Object.assign(sec, { size: +b.dataset.size, doors: true, hinge: 'L' });
      if (sec.type === 'custom') Object.assign(sec, { innerW: 500 - 2 * S.mat.t, doors: true, hinge: 'L' });
      if (sec.type === 'filler') sec.w = 50;
      if (sec.type === 'pax' || sec.type === 'custom') sec.items = presetItems(S, sec, sec.type === 'pax' ? 'shirts' : 'shelves');
      run.sections.push(sec); sel = sec.id; break;
    }
    case 'del': e.stopPropagation(); if (f) { S.runs[f.run].sections.splice(f.i, 1); if (sel === id) sel = null; } break;
    case 'up': case 'down': {
      e.stopPropagation(); if (!f) return;
      const arr = S.runs[f.run].sections, j = f.i + (a === 'up' ? -1 : 1);
      if (j < 0 || j >= arr.length) return;
      [arr[f.i], arr[j]] = [arr[j], arr[f.i]]; break;
    }
    case 'autofill': autofill(b.dataset.run); break;
    case 'rest': { const key = b.dataset.side === 'left' ? 'blindOpenL' : 'blindOpenR'; S.corners[key] = Math.max(250, (S.corners[key] ?? S.corners.blindOpen) + +b.dataset.free); break; }
    case 'grid': if (f) { const st = +b.dataset.step; const w = Math.max(st, Math.round(sectionWidth(S, f.sec) / st) * st); f.sec.innerW = w - 2 * S.mat.t; } break;
    case 'preset': if (f) f.sec.items = presetItems(S, f.sec, b.dataset.p); break;
    case 'additem': {
      if (!f) return;
      const type = $('#additem').value, hz = holeZs(S, sc.d);
      const used = new Set(f.sec.items.map(i => i.n));
      let n = Math.floor(hz.length / 2); while (used.has(n) && n > 0) n--;
      f.sec.items.push({ id: uid('i'), type, n, side: 'full' }); break;
    }
    case 'delitem': if (f) f.sec.items.splice(+b.dataset.j, 1); break;
    case 'n': if (f) { const it = f.sec.items[+b.dataset.j]; it.n = Math.max(0, Math.min(holeZs(S, sc.d).length - 1, it.n + +b.dataset.dn)); } break;
    case 'fmode': S.view.frontMode = b.dataset.m; saveLocal(S); renderToolbar(); renderView(); return;
    case 'zreset': zoom.cur && zoom.cur.reset(); return;
    case 'doors3d': doorsOpen = !doorsOpen; v3d && v3d.setDoors(doorsOpen); renderToolbar(); return;
    case 'liftfix': {
      const e = bedEl(); if (!e || !e.bed.lift) return;
      Object.assign(S.bed.lift, e.bed.lift.disp, { auto: false }); break;
    }
    case 'citem-add': case 'citem-even': case 'citem-del': case 'citem-reset': {
      const K = b.dataset.k, key = 'items' + K, d = sc.d;
      const zI0 = d.plinth + d.t, zI1 = d.Htot - d.t;
      if (a === 'citem-reset') { delete S.corners[key]; break; }
      let items = Array.isArray(S.corners[key]) ? S.corners[key] : null, fresh = false;
      if (!items || !items.length) {   // aus den bisherigen n Böden übernehmen
        const n = Math.max(0, +S.corners['shelves' + K] || 0);
        items = Array.from({ length: n }, (_, i) => ({ type: 'shelf', z: Math.round(zI0 + (i + 1) * (zI1 - zI0) / (n + 1)) }));
        fresh = true;
      }
      if (a === 'citem-del') items.splice(+b.dataset.j, 1);
      if (a === 'citem-add') {
        const zs = [zI0, ...items.map(i => i.z).sort((x, y) => x - y), zI1];
        let bi = zs.length - 1;   // größte Lücke, bei Gleichstand die oberste
        for (let i = zs.length - 1; i >= 1; i--) if (zs[i] - zs[i - 1] > zs[bi] - zs[bi - 1] + 1) bi = i;
        if (b.dataset.type === 'rod') {
          if (fresh || items.every(i => i.type === 'shelf') && zs[bi] - zs[bi - 1] < 800) {
            // Stange oben unter den Deckel, Böden im Hängebereich darunter entfernen
            const zr = Math.round(zI1 - 60);
            items = items.filter(i => i.z < zr - 1000 || i.z > zr + 40);
            items.push({ type: 'rod', z: zr });
          } else items.push({ type: 'rod', z: Math.round(zs[bi] - 60) });
        } else items.push({ type: 'shelf', z: Math.round((zs[bi] + zs[bi - 1]) / 2) });
      }
      if (a === 'citem-even' && items.length) {
        // Abstände gewichtet: unter einer Stange mehr Platz (Hängehöhe) als unter einem Boden
        items.sort((x, y) => x.z - y.z);
        const w = items.map(i => i.type === 'rod' ? 2.5 : 1), sum = w.reduce((x, y) => x + y, 0) + 0.4;
        let acc = 0;
        items.forEach((it, i) => { acc += w[i]; it.z = Math.round(zI0 + acc / sum * (zI1 - zI0)) - (it.type === 'rod' ? 0 : 0); });
      }
      items.sort((x, y) => x.z - y.z);
      S.corners[key] = items; break;
    }
    case 'bed3d': setBedAngle((+S.view.bedAngle || 0) > 45 ? 0 : 90, true); renderToolbar(); return;
    case 'room3d': if (v3d) { v3d.showRoom = !v3d.showRoom; v3d.update(S, sc, sel); } return;
    case 'cat3d': if (v3d) { v3d.catColors = !v3d.catColors; v3d.update(S, sc, sel); renderToolbar(); } return;
    case 'hidedoors': if (v3d) { v3d.showDoors = !v3d.showDoors; v3d.update(S, sc, sel); } return;
    case 'csv': return downloadCSV(b.dataset.what);
    case 'print': window.print(); return;
    case 'save': return download('schrankplaner.json', JSON.stringify(S, null, 2), 'application/json');
    case 'load': $('#loadFile').click(); return;
    case 'reset': if (confirm('Planung auf Standardwerte zurücksetzen?')) { S = defaultState(); sel = null; } else return; break;
    default: return;
  }
  renderAll();
});

$('#loadFile').addEventListener('change', async e => {
  const file = e.target.files[0]; if (!file) return;
  try { S = migrate(JSON.parse(await file.text())); sel = null; renderAll(); } catch (err) { alert('Datei konnte nicht gelesen werden: ' + err.message); }
  e.target.value = '';
});

function autofill(key) {
  const run = S.runs[key];
  const [a, b] = runRange(zoneState(S), key);
  const keep = run.sections.filter(x => x.type !== 'pax');
  const fixed = keep.reduce((s0, x) => s0 + sectionWidth(S, x), 0);
  const len = b - a - fixed;
  const w = z => S.pax.innerW[z] + 2 * S.mat.t;
  let best = { used: -1, n: 99, combo: [] };
  for (let i = 0; i * w(100) <= len; i++) for (let j = 0; i * w(100) + j * w(75) <= len; j++) for (let k = 0; i * w(100) + j * w(75) + k * w(50) <= len; k++) {
    const used = i * w(100) + j * w(75) + k * w(50), n = i + j + k;
    if (used > best.used + 0.5 || (Math.abs(used - best.used) < 0.5 && n < best.n)) best = { used, n, combo: [...Array(i).fill(100), ...Array(j).fill(75), ...Array(k).fill(50)] };
  }
  const pax = best.combo.map(z => { const sec = { id: uid(), type: 'pax', size: z, doors: true, hinge: 'L' }; sec.items = presetItems(S, sec, 'shirts'); return sec; });
  run.sections = run.align === 'end' ? [...pax, ...keep] : [...keep, ...pax];
}

function download(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function downloadCSV(what) {
  if (what === 'cut') download('zuschnitt.csv', toCSV(cutList(sc).rows.map(r => ({ ...r, pnList: (r.pns || []).join(' ') })), [['qty', 'Anzahl'], ['pnList', 'Teile-Nr.'], ['name', 'Teil'], ['mat', 'Werkstoff'], ['L', 'Länge'], ['W', 'Breite'], ['t', 'Stärke']]), 'text/csv');
  else if (what === 'shop') download('einkauf.csv', toCSV(shopList(sc, S, fplan, splan), [['qty', 'Anzahl'], ['name', 'Artikel'], ['art', 'Artikelnr.'], ['unit', 'Einzelpreis'], ['sum', 'Summe'], ['group', 'Gruppe'], ['note', 'Hinweis']]), 'text/csv');
  else {
    const rows = [];
    for (const dr of drills) {
      for (const x of dr.xs) for (const z of dr.zs) rows.push({ part: `${dr.label} ${dr.side}`, kind: 'Lochreihe', x, z: r0(z) });
      for (const p of dr.plates) for (const z of [p.a, p.b]) rows.push({ part: `${dr.label} ${dr.side}`, kind: p.onGrid ? 'Montageplatte (Raster)' : 'Montageplatte (Zusatz)', x: dr.hingeX, z: r0(z) });
    }
    download('bohrplan.csv', toCSV(rows, [['part', 'Seitenwand'], ['kind', 'Art'], ['x', 'ab Vorderkante'], ['z', 'ab Unterkante']]), 'text/csv');
  }
}

let View3D = null;
import('./view3d.js?v=54').then(m => { View3D = m.View3D; if (tab === '3d') renderView(); }).catch(err => console.warn('3D nicht verfügbar', err));
const _rv = renderView;
// 3D erst rendern, wenn Modul geladen ist
renderView = function () { if (tab === '3d' && !View3D) { view3d.hidden = false; view.hidden = true; view3d.innerHTML = '<p style="padding:16px">3D wird geladen …</p>'; return; } return _rv(); };

renderAll();
