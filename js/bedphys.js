// Klappbett-Mechanik: Schwerkraft, Gasdruckfedern, Handkraft des Bedieners über den Schwenkwinkel.
// Koordinaten relativ zur Achse: d = Richtung Raum, z = nach oben (mm). Bettkoordinaten (Y, Z):
// Y = zur Wand (eingeklappt), Z = entlang des Betts. Lage bei Winkel θ (0 = eingeklappt, 90° = offen):
//   d = −Y·cosθ + Z·sinθ,   z = Y·sinθ + Z·cosθ
const G = 9.81;
const pos = (Y, Z, th) => [-Y * Math.cos(th) + Z * Math.sin(th), Y * Math.sin(th) + Z * Math.cos(th)];

// Kräfte bei Winkel deg. phys: { mass, Yc, Zc, gripY, gripZ, za }, gas: { n, F, prog, Ad, Az, BY, BZ, Lext, stroke }
export function evalBed(phys, gas, deg) {
  const th = deg * Math.PI / 180;
  const [dc] = pos(phys.Yc, phys.Zc, th);
  const Mg = phys.mass * G * dc / 1000;                       // Nm, positiv = öffnet (Bett fällt)
  let Ms = 0, L = null, Fs = 0;
  if (gas && gas.n > 0) {
    const [dB, zB] = pos(gas.BY, gas.BZ, th);
    const vd = dB - gas.Ad, vz = zB - gas.Az;
    L = Math.hypot(vd, vz);
    const comp = gas.stroke > 0 ? Math.max(0, Math.min(1, (gas.Lext - L) / gas.stroke)) : 0;
    Fs = gas.F * (1 + (gas.prog - 1) * comp);                  // Kraft je Feder (N), progressiv beim Einfahren
    const fd = Fs * vd / L, fz = Fs * vz / L;                  // Feder drückt B von A weg
    Ms = gas.n * (fd * zB - fz * dB) / 1000;                   // Nm, positiv = öffnet
  }
  const M = Mg + Ms;
  const r = Math.hypot(phys.gripY, phys.gripZ) / 1000;        // Hebel Griff (m)
  return { Mg, Ms, M, Fhand: M / r, L, Fs };                   // Fhand > 0: Bett will fallen (halten), < 0: will zu (ziehen)
}

export function curve(phys, gas, step = 3) {
  const out = [];
  for (let a = 0; a <= 90 + 1e-9; a += step) out.push({ a, ...evalBed(phys, gas, a) });
  return out;
}

// Federgeometrie aus Anlenkpunkten: nötige Ausfahrlänge und Hub
export function springGeometry(gas) {
  let lo = Infinity, hi = -Infinity, minZ = Infinity;
  for (let a = 0; a <= 90; a += 2) {
    const th = a * Math.PI / 180, [dB, zB] = pos(gas.BY, gas.BZ, th);
    const L = Math.hypot(dB - gas.Ad, zB - gas.Az); lo = Math.min(lo, L); hi = Math.max(hi, L); minZ = Math.min(minZ, zB);
  }
  return { Lmin: lo, Lmax: hi, stroke: hi - lo, minZ };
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

// Anlenkpunkte und Federkraft auslegen. lim: Grenzen der Anlenkpunkte
export function optimize(phys, base, lim, Fmax = 2500) {
  let rnd = 12345;
  const rand = () => (rnd = (rnd * 16807) % 2147483647) / 2147483647;
  const within = (v, [a, b]) => Math.max(a, Math.min(b, v));
  const evalG = g => {
    const geo = springGeometry(g);
    if (geo.minZ + phys.za < 15) return null;                  // Anlenkpunkt am Bett darf nicht in den Boden
    const stroke = geo.stroke + 10, Lext = geo.Lmax + 5;
    if (stroke < 30 || geo.Lmin < stroke + 100 || Lext > 1000) return null;   // Federkörper muss Platz haben
    const gg = { ...g, stroke, Lext };
    const F = bestF(phys, gg, Fmax);
    const full = { ...gg, F };
    return { g: full, s: score(phys, full) };
  };
  let best = evalG(base);
  const sample = () => ({ ...base, Ad: lim.Ad[0] + rand() * (lim.Ad[1] - lim.Ad[0]), Az: lim.Az[0] + rand() * (lim.Az[1] - lim.Az[0]), BY: lim.BY[0] + rand() * (lim.BY[1] - lim.BY[0]), BZ: lim.BZ[0] + rand() * (lim.BZ[1] - lim.BZ[0]) });
  for (let i = 0; i < 1500; i++) { const r = evalG(sample()); if (r && (!best || r.s < best.s)) best = r; }
  if (!best) return null;
  let step = 80;
  for (let it = 0; it < 900; it++) {
    const g = best.g, k = ['Ad', 'Az', 'BY', 'BZ'][it % 4], sg = rand() < 0.5 ? -1 : 1;
    const cand = { ...g, [k]: within(g[k] + sg * step * rand(), lim[k]) };
    const r = evalG(cand);
    if (r && r.s < best.s) best = r;
    if (it % 100 === 99) step *= 0.6;
  }
  return { gas: best.g, score: best.s };
}

// ---------------------------------------------------------------------------------------------
// Auslegung für eine VORGEGEBENE Feder (Kraft, Hub, Ausfahrlänge): gesucht werden Achshöhe,
// Achsabstand hinter der Korpusvorderkante und beide Anlenkpunkte.
// geo (aus dem Aufbau): Bett-Eckpunkte bei Referenzachse (za0, c0), Front-Rechteck, Schrankmaße.
// Bettkoordinaten verschieben sich mit der Achse: Y' = Y − (c − c0) für alle Teile;
// die Fronten hängen an der festen Türhöhe: Z' = Z − (za − za0); der Rahmen hängt an der Achse.
// ---------------------------------------------------------------------------------------------
const toBed = (d, z, th) => [-d * Math.cos(th) + z * Math.sin(th), d * Math.sin(th) + z * Math.cos(th)];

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

export function fixedSpringEval(geo, spec, v) {
  // v: { za, c, aD, aZ, bY, bZ } (aD/aZ: Schrankpunkt absolut ab Schrank-Hinterkante/Boden; bY ab Innenseite Bodenplatte)
  const dc = v.c - geo.c0, dz = v.za - geo.za0, da = geo.D - v.c;
  const gas = { n: spec.n, F: spec.F, prog: spec.prog, Lext: spec.Lext, stroke: spec.stroke,
    Ad: v.aD - da, Az: v.aZ - v.za, BY: -v.c + geo.frontT + v.bY, BZ: v.bZ };
  const phys = { mass: geo.mass, Yc: geo.Yc - dc, Zc: geo.Zc - dz * geo.mClad / geo.mass, gripY: -(v.c + geo.doorT), gripZ: geo.gripH - v.za, za: v.za };
  const m = 10;   // Sicherheitsabstand Feder/Beschlag – Front
  const clad = { Y0: -(v.c + geo.doorT) - m, Y1: -v.c + m, Z0: geo.clad.Z0 - dz - m, Z1: geo.clad.Z1 - dz + m };
  let bad = 0;
  for (let a = 0; a <= 90; a += 1) {
    const th = a * Math.PI / 180, s = Math.sin(th), c = Math.cos(th);
    if (a % 5 === 0) for (const [Y, Z, isClad] of geo.pts) {
      const Yp = Y - dc, Zp = isClad ? Z - dz : Z, z = v.za + Yp * s + Zp * c;
      if (z < geo.floorGap) bad += geo.floorGap - z;                        // Fußboden
      if (!isClad && z > geo.zTop) bad += z - geo.zTop;                      // Deckel
      if (isClad && z > geo.zCrown) bad += z - geo.zCrown;                   // Zierleiste
    }
    const [dB, zB] = [-gas.BY * c + gas.BZ * s, gas.BY * s + gas.BZ * c];
    if (v.za + zB < 15) bad += 15 - (v.za + zB);
    const L = Math.hypot(dB - gas.Ad, zB - gas.Az);
    if (L > spec.Lext - 2) bad += L - (spec.Lext - 2);                          // Feder überdehnt (2 mm Reserve)
    if (L < spec.Lext - spec.stroke + 2) bad += spec.Lext - spec.stroke + 2 - L;  // Feder auf Block (2 mm Reserve)
    const A = toBed(gas.Ad, gas.Az, th);
    if (segHitsRect(A, [gas.BY, gas.BZ], clad)) bad += 50;                    // Feder im Bereich der Front
  }
  const c = curve(phys, gas, 5);
  let worst = 0;
  for (const p of c) if (p.a <= 80) worst = Math.max(worst, Math.abs(p.Fhand));
  let pen = 0;
  if (c[0].Fhand > 0) pen += 5 * c[0].Fhand;
  if (c[c.length - 1].Fhand < -30) pen += 5 * (-30 - c[c.length - 1].Fhand);
  return { ok: bad === 0, score: worst + pen + bad * 100, worst, gas, phys };
}

export function optimizeFixed(geo, spec, lim, start = null) {
  let rnd = 98765;
  const rand = () => (rnd = (rnd * 16807) % 2147483647) / 2147483647;
  const keys = ['za', 'c', 'aD', 'aZ', 'bY', 'bZ'];
  const clamp = (k, x) => Math.max(lim[k][0], Math.min(lim[k][1], x));
  const sample = () => Object.fromEntries(keys.map(k => [k, lim[k][0] + rand() * (lim[k][1] - lim[k][0])]));
  const refine = (cur, iters, step) => {
    for (let it = 0; it < iters; it++) {
      const k = keys[it % keys.length], span = lim[k][1] - lim[k][0];
      const v = { ...cur.v, [k]: clamp(k, cur.v[k] + (rand() * 2 - 1) * span * 0.2 * step) };
      const r = fixedSpringEval(geo, spec, v);
      if (r.score < cur.r.score) cur = { v, r };
      if (it % 300 === 299) step *= 0.6;
    }
    return cur;
  };
  let best;
  if (start) {
    // Nachlauf: nur lokal um die vorige Lösung verfeinern
    const v0 = Object.fromEntries(keys.map(k => [k, clamp(k, start[k])]));
    best = refine({ v: v0, r: fixedSpringEval(geo, spec, v0) }, 1500, 0.15);
  } else {
    // viele unabhängige Starts (je bester von 1200 Zufallspunkten), jeweils lokal verfeinert
    for (let st = 0; st < 16; st++) {
      let cur = null;
      for (let i = 0; i < 1200; i++) { const v = sample(), r = fixedSpringEval(geo, spec, v); if (!cur || r.score < cur.r.score) cur = { v, r }; }
      cur = refine(cur, 2000, 1);
      if (!best || cur.r.score < best.r.score) best = cur;
    }
  }
  // auf ganze Millimeter wie in der Eingabe (Achshöhe abrunden: eingeklappt nie höher als geprüft)
  const q = x => {
    const za = Math.floor(x.za), c = Math.round(x.c), da = geo.D - c;
    return { za, c, aD: Math.round(x.aD - da) + da, aZ: Math.round(x.aZ - za) + za,
      bY: Math.round(-c + geo.frontT + x.bY) + c - geo.frontT, bZ: Math.round(x.bZ) };
  };
  const vq = q(best.v), rq = fixedSpringEval(geo, spec, vq);
  return rq.ok || !best.r.ok ? { v: vq, ...rq } : { v: best.v, ...best.r };
}
