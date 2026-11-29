// Klappbett-Mechanik: Schwerkraft, Gasdruckfedern, Handkraft des Bedieners über den Schwenkwinkel.
// Koordinaten relativ zur Achse: d = Richtung Raum, z = nach oben (mm). Bettkoordinaten (Y, Z):
// Y = zur Wand (eingeklappt), Z = entlang des Betts. Lage bei Winkel θ (0 = eingeklappt, 90° = offen):
//   d = −Y·cosθ + Z·sinθ,   z = Y·sinθ + Z·cosθ
// Federn: je Seite eine (n = 2) oder zwei (n = 4). Bei n = 4 gibt es zwei Anlenkungen (Satz 1: Ad/Az/BY/BZ,
// Satz 2: Ad2/Az2/BY2/BZ2); beide Federn einer Seite liegen in derselben Ebene seitlich neben der Zarge
// und dürfen sich über den ganzen Schwenkweg nicht berühren.
const G = 9.81;
const pos = (Y, Z, th) => [-Y * Math.cos(th) + Z * Math.sin(th), Y * Math.sin(th) + Z * Math.cos(th)];
const toBed = (d, z, th) => [-d * Math.cos(th) + z * Math.sin(th), d * Math.sin(th) + z * Math.cos(th)];

export const SPRING_R = 11;          // Radius Federkörper (Ø22)
export const FRONT_CLEAR = 20;       // Abstand Federachse – Bettfront (Radius + Luft)
export const SPRING_SEP = 35;        // Abstand der Federachsen zweier Federn auf einer Seite (2 × Radius + Luft)

// Anlenkungs-Sätze (je Satz eine Feder links und rechts)
export function gasSets(gas) {
  if (!gas || !(gas.n > 0) || gas.Ad === undefined) return [];
  const s1 = { Ad: gas.Ad, Az: gas.Az, BY: gas.BY, BZ: gas.BZ };
  if (gas.n < 4) return [s1];
  const d = k => gas[k + '2'] !== undefined ? gas[k + '2'] : gas[k];
  return [s1, { Ad: d('Ad'), Az: d('Az'), BY: d('BY'), BZ: d('BZ') }];
}

// Kräfte bei Winkel deg. phys: { mass, Yc, Zc, gripY, gripZ, za }, gas: { n, F, prog, Lext, stroke, Ad.., Ad2.. }
export function evalBed(phys, gas, deg) {
  const th = deg * Math.PI / 180;
  const [dc] = pos(phys.Yc, phys.Zc, th);
  const Mg = phys.mass * G * dc / 1000;                       // Nm, positiv = öffnet (Bett fällt)
  let Ms = 0, L = null, Fs = 0;
  const Ls = [];
  for (const st of gasSets(gas)) {
    const [dB, zB] = pos(st.BY, st.BZ, th);
    const vd = dB - st.Ad, vz = zB - st.Az, l = Math.hypot(vd, vz);
    const comp = gas.stroke > 0 ? Math.max(0, Math.min(1, (gas.Lext - l) / gas.stroke)) : 0;
    const f = gas.F * (1 + (gas.prog - 1) * comp);           // Kraft je Feder (N), progressiv beim Einfahren
    const fd = f * vd / l, fz = f * vz / l;                    // Feder drückt B von A weg
    Ms += 2 * (fd * zB - fz * dB) / 1000;                      // Nm, positiv = öffnet (je Satz 2 Federn)
    if (L === null) { L = l; Fs = f; }
    Ls.push(l);
  }
  const M = Mg + Ms;
  const r = Math.hypot(phys.gripY, phys.gripZ) / 1000;        // Hebel Griff (m)
  return { Mg, Ms, M, Fhand: M / r, L, Ls, Fs };               // Fhand > 0: Bett will fallen (halten), < 0: will zu (ziehen)
}

export function curve(phys, gas, step = 3) {
  const out = [];
  for (let a = 0; a <= 90 + 1e-9; a += step) out.push({ a, ...evalBed(phys, gas, a) });
  return out;
}

// Federgeometrie aus Anlenkpunkten (alle Sätze): nötige Ausfahrlänge und Hub
export function springGeometry(gas) {
  let lo = Infinity, hi = -Infinity, minZ = Infinity;
  for (const st of gasSets(gas)) for (let a = 0; a <= 90; a += 2) {
    const th = a * Math.PI / 180, [dB, zB] = pos(st.BY, st.BZ, th);
    const L = Math.hypot(dB - st.Ad, zB - st.Az); lo = Math.min(lo, L); hi = Math.max(hi, L); minZ = Math.min(minZ, zB);
  }
  return { Lmin: lo, Lmax: hi, stroke: hi - lo, minZ };
}

// ---- Geometrie-Helfer (2D, Bettkoordinaten) ----
function segHitsRect(p, q, r) {   // Strecke p-q (Y,Z) schneidet Rechteck r {Y0,Y1,Z0,Z1}? (Liang-Barsky)
  let t0 = 0, t1 = 1;
  const dx = q[0] - p[0], dy = q[1] - p[1];
  for (const [pp, qq] of [[-dx, p[0] - r.Y0], [dx, r.Y1 - p[0]], [-dy, p[1] - r.Z0], [dy, r.Z1 - p[1]]]) {
    if (Math.abs(pp) < 1e-9) { if (qq < 0) return false; continue; }
    const t = qq / pp;
    if (pp < 0) { if (t > t1) return false; if (t > t0) t0 = t; } else { if (t < t0) return false; if (t < t1) t1 = t; }
  }
  return t0 < t1;
}
function ptSeg(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}
function segCross(a, b, c, d) {
  const o = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
}
function segDist(a, b, c, d) {
  if (segCross(a, b, c, d)) return 0;
  return Math.min(ptSeg(a, c, d), ptSeg(b, c, d), ptSeg(c, a, b), ptSeg(d, a, b));
}

// Kollisionen der Federn über den Schwenkweg (Strafwert, 0 = frei):
// - Federachse muss FRONT_CLEAR Abstand zur Bettfront halten (Front reicht über die ganze Breite,
//   die Feder sitzt seitlich neben der Zarge in derselben Flucht)
// - zwei Federn einer Seite: Achsen mindestens SPRING_SEP auseinander, nie überkreuzt
// clad: Front-Rechteck in Bettkoordinaten {Y0,Y1,Z0,Z1}
export function springClash(sets, clad, step = 1, extra = 0) {
  if (!sets.length) return 0;
  const m = FRONT_CLEAR + extra, sep = SPRING_SEP + extra;
  const r = clad ? { Y0: clad.Y0 - m, Y1: clad.Y1 + m, Z0: clad.Z0 - m, Z1: clad.Z1 + m } : null;
  let bad = 0;
  for (let a = 0; a <= 90; a += step) {
    const th = a * Math.PI / 180;
    const seg = sets.map(st => [toBed(st.Ad, st.Az, th), [st.BY, st.BZ]]);
    if (r) for (const [A, B] of seg) if (segHitsRect(A, B, r)) bad += 50;
    if (seg.length > 1) { const dd = segDist(seg[0][0], seg[0][1], seg[1][0], seg[1][1]); if (dd < sep) bad += sep - dd; }
  }
  return bad;
}

// Satz um die Bettachse gedreht (Schrankpunkt und Bettpunkt um denselben Winkel): Federlänge und
// Moment bleiben in jeder Stellung exakt gleich – gleicher Federtyp, andere Lage.
export function rotSet(st, phi) {
  const c = Math.cos(phi), s = Math.sin(phi);
  const b0 = [-st.BY, st.BZ];
  return { Ad: c * st.Ad + s * st.Az, Az: -s * st.Ad + c * st.Az, BY: -(c * b0[0] + s * b0[1]), BZ: -s * b0[0] + c * b0[1] };
}

function score(phys, gas) {
  const c = curve(phys, gas, 5);
  let worst = 0, pen = 0;
  for (const p of c) worst = Math.max(worst, Math.abs(p.Fhand));
  if (c[0].Fhand > 0) pen += 5 * c[0].Fhand;                  // eingeklappt muss das Bett zu bleiben
  const last = c[c.length - 1];
  if (last.Fhand < -30) pen += 5 * (-30 - last.Fhand);         // offen soll es liegen bleiben
  return worst + pen;
}

// optimale Federkraft für gegebene Geometrie (Minimax, Ternärsuche)
function bestF(phys, gas, Fmax) {
  let a = 0, b = Fmax;
  for (let i = 0; i < 40; i++) {
    const m1 = a + (b - a) / 3, m2 = b - (b - a) / 3;
    if (score(phys, { ...gas, F: m1 }) < score(phys, { ...gas, F: m2 })) b = m2; else a = m1;
  }
  return (a + b) / 2;
}

// Anlenkpunkte und Federkraft auslegen (Achse fest). lim: Grenzen der Anlenkpunkte; clad: Front-Rechteck (Bettkoord.)
export function optimize(phys, base, lim, Fmax = 2500, clad = null) {
  let rnd = 12345;
  const rand = () => (rnd = (rnd * 16807) % 2147483647) / 2147483647;
  const within = (v, [a, b]) => Math.max(a, Math.min(b, v));
  const two = base.n >= 4;
  const keys = two ? ['Ad', 'Az', 'BY', 'BZ', 'Ad2', 'Az2', 'BY2', 'BZ2'] : ['Ad', 'Az', 'BY', 'BZ'];
  const lk = k => lim[k.replace('2', '')];
  const evalG = g => {
    const geo = springGeometry(g);
    if (geo.minZ + phys.za < 15) return null;                  // Anlenkpunkt am Bett darf nicht in den Boden
    const stroke = geo.stroke + 10, Lext = geo.Lmax + 5;
    if (stroke < 30 || geo.Lmin < stroke + 100 || Lext > 1000) return null;   // Federkörper muss Platz haben
    if (springClash(gasSets(g), clad, 2, 3) > 0) return null;     // Front / zweite Feder
    const gg = { ...g, stroke, Lext };
    const F = bestF(phys, gg, Fmax);
    const full = { ...gg, F };
    return { g: full, s: score(phys, full) };
  };
  let best = base.Ad !== undefined && (!two || base.Ad2 !== undefined) ? evalG(base) : null;
  const sample = () => ({ ...base, ...Object.fromEntries(keys.map(k => [k, lk(k)[0] + rand() * (lk(k)[1] - lk(k)[0])])) });
  if (two) {
    // Start: ein Paar auslegen, zweite Feder als um die Achse gedrehte Kopie (gleiche Länge, gleiches Moment)
    const one = optimize(phys, { ...base, n: 2 }, lim, Fmax, clad);
    if (one) for (let i = 0; i < 240; i++) {
      const g1 = one.gas, phi = (i % 2 ? 1 : -1) * (2 + (i >> 1) * 0.5) * Math.PI / 180, f = (i % 6) / 5;
      const s1 = rotSet(g1, -phi * f), s2 = rotSet(g1, phi * (1 - f));
      const g = { ...base, ...s1, Ad2: s2.Ad, Az2: s2.Az, BY2: s2.BY, BZ2: s2.BZ };
      if (keys.some(k => g[k] < lk(k)[0] || g[k] > lk(k)[1])) continue;
      const r = evalG(g); if (r && (!best || r.s < best.s)) best = r;
    }
  }
  for (let i = 0; i < 1500; i++) { const r = evalG(sample()); if (r && (!best || r.s < best.s)) best = r; }
  if (!best) return null;
  let step = 80;
  for (let it = 0; it < (two ? 1600 : 900); it++) {
    const g = best.g, k = keys[it % keys.length], sg = rand() < 0.5 ? -1 : 1;
    const cand = { ...g, [k]: within(g[k] + sg * step * rand(), lk(k)) };
    const r = evalG(cand);
    if (r && r.s < best.s) best = r;
    if (it % 100 === 99) step *= 0.6;
  }
  return { gas: best.g, score: best.s };
}

// ---------------------------------------------------------------------------------------------
// Auslegung für eine VORGEGEBENE Feder (Kraft, Hub, Ausfahrlänge): gesucht werden Achshöhe,
// Achsabstand hinter der Korpusvorderkante und die Anlenkpunkte (bei 4 Federn zwei Sätze).
// geo (aus dem Aufbau): Bett-Eckpunkte bei Referenzachse (za0, c0), Front-Rechteck, Schrankmaße.
// Bettkoordinaten verschieben sich mit der Achse: Y' = Y − (c − c0) für alle Teile;
// die Fronten hängen an der festen Türhöhe: Z' = Z − (za − za0); der Rahmen hängt an der Achse.
// v: { za, c, aD, aZ, bY, bZ [, aD2, aZ2, bY2, bZ2] } (aD/aZ: Schrankpunkt absolut ab Schrank-Hinterkante/Boden;
//    bY ab Innenseite Bodenplatte)
// ---------------------------------------------------------------------------------------------
const setKeys = two => two ? [['aD', 'aZ', 'bY', 'bZ'], ['aD2', 'aZ2', 'bY2', 'bZ2']] : [['aD', 'aZ', 'bY', 'bZ']];

function hull(pts) {   // konvexe Hülle (Monotone Chain) in (Y, Z)
  const P = pts.map(p => [p[0], p[1]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (P.length < 3) return P;
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const p of P) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (let i = P.length - 1; i >= 0; i--) { const p = P[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
// Eckpunkte je Gruppe (Rahmen / Fronten) auf die konvexe Hülle reduzieren (Verschiebung je Gruppe einheitlich)
function hullPts(geo) {
  if (!geo._hp) geo._hp = [false, true].flatMap(cl => hull(geo.pts.filter(p => !!p[2] === cl)).map(([Y, Z]) => [Y, Z, cl]));
  return geo._hp;
}

export function fixedSpringEval(geo, spec, v, fine = false) {
  const two = spec.n >= 4;
  const dc = v.c - geo.c0, dz = v.za - geo.za0, da = geo.D - v.c;
  const sets = setKeys(two).map(([kd, kz, ky, kb]) => ({ Ad: v[kd] - da, Az: v[kz] - v.za, BY: -v.c + geo.frontT + v[ky], BZ: v[kb] }));
  const gas = { n: spec.n, F: spec.F, prog: spec.prog, Lext: spec.Lext, stroke: spec.stroke, ...sets[0] };
  if (two) Object.assign(gas, { Ad2: sets[1].Ad, Az2: sets[1].Az, BY2: sets[1].BY, BZ2: sets[1].BZ });
  const phys = { mass: geo.mass, Yc: geo.Yc - dc, Zc: geo.Zc - dz * geo.mClad / geo.mass, gripY: -(v.c + geo.doorT), gripZ: geo.gripH - v.za, za: v.za };
  const clad = { Y0: -(v.c + geo.doorT), Y1: -v.c, Z0: geo.clad.Z0 - dz, Z1: geo.clad.Z1 - dz };
  let bad = 0;
  const mg = fine ? 0 : 1.5;   // Suche mit Zuschlag, damit das Runden auf ganze mm die Grenzen nicht verletzt
  for (let a = 0; a <= 90; a += fine ? 1 : 2) {
    const th = a * Math.PI / 180, s = Math.sin(th), c = Math.cos(th);
    if (a % (fine ? 1 : 5) === 0) for (const [Y, Z, isClad] of hullPts(geo)) {
      const Yp = Y - dc, Zp = isClad ? Z - dz : Z, z = v.za + Yp * s + Zp * c;
      if (z < geo.floorGap + mg) bad += geo.floorGap + mg - z;                        // Fußboden
      if (!isClad && z > geo.zTop - mg) bad += z - geo.zTop + mg;                      // Deckel
      if (isClad && z > geo.zCrown - mg) bad += z - geo.zCrown + mg;                   // Zierleiste
    }
    for (const st of sets) {
      const [dB, zB] = [-st.BY * c + st.BZ * s, st.BY * s + st.BZ * c];
      if (v.za + zB < 15 + mg) bad += 15 + mg - (v.za + zB);
      const L = Math.hypot(dB - st.Ad, zB - st.Az);
      if (L > spec.Lext - 2 - mg) bad += L - (spec.Lext - 2 - mg);                          // Feder überdehnt (2 mm Reserve)
      if (L < spec.Lext - spec.stroke + 2 + mg) bad += spec.Lext - spec.stroke + 2 + mg - L;  // Feder auf Block (2 mm Reserve)
    }
  }
  bad += fine ? springClash(sets, clad, 1) : springClash(sets, clad, 2, 3);   // Suche grob mit Zuschlag, Endprüfung fein                                           // Front, zweite Feder
  const cv = curve(phys, gas, 5);
  let worst = 0;
  for (const p of cv) if (p.a <= 80) worst = Math.max(worst, Math.abs(p.Fhand));
  let pen = 0;
  if (cv[0].Fhand > 0) pen += 5 * cv[0].Fhand;
  if (cv[cv.length - 1].Fhand < -30) pen += 5 * (-30 - cv[cv.length - 1].Fhand);
  return { ok: bad === 0, score: worst + pen + bad * 100, worst, gas, phys };
}

export function optimizeFixed(geo, spec, lim, start = null) {
  let rnd = 98765;
  const rand = () => (rnd = (rnd * 16807) % 2147483647) / 2147483647;
  const two = spec.n >= 4;
  const keys = ['za', 'c', ...setKeys(two).flat()];
  const lk = k => lim[k.replace('2', '')];
  const clamp = (k, x) => Math.max(lk(k)[0], Math.min(lk(k)[1], x));
  const sample = () => Object.fromEntries(keys.map(k => [k, lk(k)[0] + rand() * (lk(k)[1] - lk(k)[0])]));
  const refine = (cur, iters, step) => {
    for (let it = 0; it < iters; it++) {
      const k = keys[it % keys.length], span = lk(k)[1] - lk(k)[0];
      const v = { ...cur.v, [k]: clamp(k, cur.v[k] + (rand() * 2 - 1) * span * 0.2 * step) };
      const r = fixedSpringEval(geo, spec, v);
      if (r.score < cur.r.score) cur = { v, r };
      if (it % 300 === 299) step *= 0.6;
    }
    return cur;
  };
  let best;
  if (two && !(start && keys.every(k => start[k] !== undefined))) {
    // 4 Federen: erst ein Paar mit doppelter Kraft auslegen, dann die zweite Feder parallel versetzt
    // daneben setzen (Versatz in Richtung und Betrag gesucht) und alles gemeinsam verfeinern
    const one = optimizeFixed(geo, { ...spec, n: 2, F: 2 * spec.F }, lim).v;
    const da = geo.D - one.c;
    const g1 = { Ad: one.aD - da, Az: one.aZ - one.za, BY: -one.c + geo.frontT + one.bY, BZ: one.bZ };
    const toV = (st, sfx) => ({ ['aD' + sfx]: st.Ad + da, ['aZ' + sfx]: st.Az + one.za, ['bY' + sfx]: st.BY + one.c - geo.frontT, ['bZ' + sfx]: st.BZ });
    for (let i = 0; i < 240; i++) {
      const phi = (i % 2 ? 1 : -1) * (2 + (i >> 1) * 0.5) * Math.PI / 180, f = (i % 6) / 5;
      const v = { za: one.za, c: one.c, ...toV(rotSet(g1, -phi * f), ''), ...toV(rotSet(g1, phi * (1 - f)), '2') };
      if (keys.some(k => v[k] < lk(k)[0] || v[k] > lk(k)[1])) continue;
      const r = fixedSpringEval(geo, spec, v);
      if (!best || r.score < best.r.score) best = { v, r };
    }
    if (!best) { const v = sample(); best = { v, r: fixedSpringEval(geo, spec, v) }; }
    best = refine(best, 3000, 0.4);
    // zusätzlich freie Starts (falls der parallele Versatz nicht passt)
    for (let st = 0; st < 6; st++) {
      let cur = null;
      for (let i = 0; i < 1000; i++) { const v = sample(), r = fixedSpringEval(geo, spec, v); if (!cur || r.score < cur.r.score) cur = { v, r }; }
      cur = refine(cur, 2500, 1);
      if (cur.r.score < best.r.score) best = cur;
    }
  } else if (start && keys.every(k => start[k] !== undefined)) {
    // Nachlauf: nur lokal um die vorige Lösung verfeinern
    const v0 = Object.fromEntries(keys.map(k => [k, clamp(k, start[k])]));
    best = refine({ v: v0, r: fixedSpringEval(geo, spec, v0) }, two ? 2500 : 1500, 0.15);
  } else {
    // viele unabhängige Starts (je bester von N Zufallspunkten), jeweils lokal verfeinert
    for (let st = 0; st < (two ? 12 : 16); st++) {
      let cur = null;
      for (let i = 0; i < (two ? 1000 : 1200); i++) { const v = sample(), r = fixedSpringEval(geo, spec, v); if (!cur || r.score < cur.r.score) cur = { v, r }; }
      cur = refine(cur, two ? 2500 : 2000, 1);
      if (!best || cur.r.score < best.r.score) best = cur;
    }
  }
  // auf ganze Millimeter wie in der Eingabe (Achshöhe abrunden: eingeklappt nie höher als geprüft)
  const q = x => {
    const za = Math.floor(x.za), c = Math.round(x.c), da = geo.D - c, o = { za, c };
    for (const [kd, kz, ky, kb] of setKeys(two)) {
      o[kd] = Math.round(x[kd] - da) + da; o[kz] = Math.round(x[kz] - za) + za;
      o[ky] = Math.round(-c + geo.frontT + x[ky]) + c - geo.frontT; o[kb] = Math.round(x[kb]);
    }
    return o;
  };
  const vq = q(best.v), rq = fixedSpringEval(geo, spec, vq, true);
  return rq.ok || !best.r.ok ? { v: vq, ...rq } : { v: best.v, ...fixedSpringEval(geo, spec, best.v, true) };
}
