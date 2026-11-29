// Klappbett-Mechanik: Schwerkraft und Seilzug mit Rolladenmotor (Rohrmotor in SW60-Welle).
// Koordinaten relativ zur Achse: d = Richtung Raum, z = nach oben (mm). Bettkoordinaten (Y, Z):
// Y = zur Wand (eingeklappt), Z = entlang des Betts. Lage bei Winkel θ (0 = eingeklappt, 90° = offen):
//   d = −Y·cosθ + Z·sinθ,   z = Y·sinθ + Z·cosθ
//
// Je Seite ein Seil: Anschlag am Bettrahmen B (Zarge außen, Bettkoordinaten) → Umlenkpunkt P am Korpus
// (Rolle an der Seitenwand oder direkt die Welle, frei wählbar, Achskoordinaten) → auf die Rolladenwelle.
// Beide Seile wickeln einlagig auf dieselbe Welle (links und rechts), der Rohrmotor steckt in der Welle.
const G = 9.81;
export const pos = (Y, Z, th) => [-Y * Math.cos(th) + Z * Math.sin(th), Y * Math.sin(th) + Z * Math.cos(th)];
const toBed = pos;   // gleiche Drehung: Korpuspunkt (d, z) → Bettkoordinaten (Y, Z)

// a: { B: [Y, Z], P: [d, z], eta, m (Rollen je Seil), r (Wickelradius mm), etaB (Wellenlager) }
export function liftEval(phys, a, deg) {
  const th = deg * Math.PI / 180;
  const [dc] = pos(phys.Yc, phys.Zc, th);
  const Mg = phys.mass * G * dc / 1000;                        // Nm, positiv = Bett will fallen (öffnen)
  const [dB, zB] = pos(a.B[0], a.B[1], th);
  const vd = a.P[0] - dB, vz = a.P[1] - zB, Lr = Math.hypot(vd, vz);
  const lever = -(vd / Lr * zB - vz / Lr * dB);                // mm: Schließmoment je N Seilkraft
  let T = 0, slack = false, noHold = false;
  if (Mg <= 0) slack = true;                                    // Bett fällt nicht von selbst: anschieben
  else if (lever < 1) { noHold = true; T = Infinity; }          // Seil läuft durch (oder hinter) die Achse
  else T = Mg * 1000 / lever / 2;                               // N je Seil
  const e = Math.pow(a.eta, a.m) * (a.etaB || 1);
  const r = (a.r || 33) / 1000;
  const rate = lever * Math.PI / 180;                           // Seilweg je Grad Bettwinkel (mm/°)
  return { Mg, T, F: 2 * T / e, M: 2 * T * r / e, Mdown: 2 * T * r * e, lever, rate, Lr, slack, noHold };
}

export function curve(phys, a, step = 3) {
  const out = [];
  for (let d = 0; d <= 90 + 1e-9; d += step) out.push({ a: d, ...liftEval(phys, a, d) });
  return out;
}

export function liftSummary(phys, a, step = 1) {
  const c = curve(phys, a, step);
  const Ls = c.map(p => p.Lr), travel = Math.max(...Ls) - Math.min(...Ls);
  const pushTo = (c.find(p => !p.slack) || { a: 90 }).a;      // bis hier fällt das Bett nicht von selbst
  let pullTo = 0;                                               // Seil zieht im letzten Stück nicht mehr zu
  for (const p of c) { if (p.lever <= 1) pullTo = p.a; else break; }
  const fin = c.filter(p => Number.isFinite(p.M));
  const turns = travel / (2 * Math.PI * (a.r || 33));
  const rClosed = [0, 1, 2, 3, 4, 5].map(d => liftEval(phys, a, d).rate);   // geschlossener Bereich 0–5° (gradweise)
  return { rate0: rClosed[0], minRate: Math.min(...rClosed),
    maxM: Math.max(...c.map(p => p.M)), maxMdown: Math.max(...fin.map(p => p.Mdown), 0), maxT: Math.max(...c.map(p => p.T)),
    travel, turns, pushTo, pullTo, manual: Math.max(pushTo, pullTo), Lmin: Math.min(...Ls), Lmax: Math.max(...Ls), noHold: c.some(p => p.noHold) };
}

// Strecke p–q schneidet Rechteck r {Y0,Y1,Z0,Z1}? (Liang-Barsky)
function segHitsRect(p, q, r) {
  let t0 = 0, t1 = 1;
  const dx = q[0] - p[0], dy = q[1] - p[1];
  for (const [pp, qq] of [[-dx, p[0] - r.Y0], [dx, r.Y1 - p[0]], [-dy, p[1] - r.Z0], [dy, r.Z1 - p[1]]]) {
    if (Math.abs(pp) < 1e-9) { if (qq < 0) return false; continue; }
    const t = qq / pp;
    if (pp < 0) { if (t > t1) return false; if (t > t0) t0 = t; } else { if (t < t0) return false; if (t < t1) t1 = t; }
  }
  return t0 < t1;
}
// Seil (B–P) oder Rolle schwenkt in die Bettfront? (Front reicht über die ganze Breite)
export function ropeClash(a, front, clear = 15) {
  if (!front) return 0;
  const r = { Y0: front.Y0 - clear, Y1: front.Y1 + clear, Z0: front.Z0 - clear, Z1: front.Z1 + clear };
  let n = 0;
  for (let d = 0; d <= 90; d += 2) if (segHitsRect(a.B, toBed(a.P[0], a.P[1], d * Math.PI / 180), r)) n++;
  return n;
}

// Seilanschlag am Bett (B) und Umlenkpunkt am Korpus (P) optimieren: kleinstes Motormoment,
// Wickelumdrehungen ≤ Endschalterbereich, Seilweg je Grad geschlossen ≥ Mindestwert,
// kleinster Handbereich, Seil frei von der Bettfront.
// ctx: { phys, lim: { bY, bZ, pD, pZ }, eta, etaB, r, mOf(P), maxTurns, front, minRate, reach (max. Schwenkradius des Anschlags) }
export function optimizeLift(ctx) {
  let rnd = 4711;
  const rand = () => (rnd = (rnd * 16807) % 2147483647) / 2147483647;
  const keys = ['bY', 'bZ', 'pD', 'pZ'], L = ctx.lim;
  const clamp = (k, x) => Math.max(L[k][0], Math.min(L[k][1], x));
  const mk = v => ({ B: [v.bY, v.bZ], P: [v.pD, v.pZ], eta: ctx.eta, etaB: ctx.etaB, r: ctx.r, m: ctx.mOf([v.pD, v.pZ]) });
  const evalV = (v, step = 2) => {
    const a = mk(v), sm = liftSummary(ctx.phys, a, step);
    let pen = 0;
    if (sm.noHold) pen += 1e6;
    if (sm.turns > ctx.maxTurns) pen += (sm.turns - ctx.maxTurns) * 20;
    pen += ropeClash(a, ctx.front) * 50;
    if (ctx.reach && Math.hypot(v.bY, v.bZ) > ctx.reach) pen += (Math.hypot(v.bY, v.bZ) - ctx.reach) * 2;   // Ausleger schwenkt an Deckel/Welle
    pen += (sm.manual - sm.pushTo) * 8;                        // Handbereich über den Schwerpunkt hinaus
    if (sm.minRate < ctx.minRate + 0.05) pen += (ctx.minRate + 0.05 - sm.minRate) * 2000;   // kleiner Zuschlag gegen Rundung   // Seilweg/Grad geschlossen
    return { score: (Number.isFinite(sm.maxM) ? sm.maxM : 1e5) + pen, sm };
  };
  let best = null;
  for (let st = 0; st < 10; st++) {
    let cur = null;
    for (let i = 0; i < 400; i++) {
      const v = Object.fromEntries(keys.map(k => [k, L[k][0] + rand() * (L[k][1] - L[k][0])]));
      const r = evalV(v); if (!cur || r.score < cur.r.score) cur = { v, r };
    }
    let step = 0.25;
    for (let it = 0; it < 800; it++) {
      const k = keys[it % 4], span = L[k][1] - L[k][0];
      const v = { ...cur.v, [k]: clamp(k, cur.v[k] + (rand() * 2 - 1) * span * step) };
      const r = evalV(v); if (r.score < cur.r.score) cur = { v, r };
      if (it % 160 === 159) step *= 0.5;
    }
    if (!best || cur.r.score < best.r.score) best = cur;
  }
  // auf ganze mm runden und die Nachbarlagen (±2 mm) prüfen, damit die Rundung keine Bedingung verletzt
  const v0 = Object.fromEntries(keys.map(k => [k, Math.round(best.v[k])]));
  let v = v0, fin = evalV(v0, 1);
  for (const dy of [-2, -1, 0, 1, 2]) for (const dz of [-2, 0, 2]) for (const dd of [-2, -1, 0, 1, 2]) for (const dp of [-2, 0, 2]) {
    const c = { bY: clamp('bY', v0.bY + dy), bZ: clamp('bZ', v0.bZ + dz), pD: clamp('pD', v0.pD + dd), pZ: clamp('pZ', v0.pZ + dp) };
    const r = evalV(c, 1); if (r.score < fin.score) { fin = r; v = c; }
  }
  const a = mk(v);
  return { v, ok: !fin.sm.noHold && fin.sm.turns <= ctx.maxTurns && !ropeClash(a, ctx.front) && (ctx.minRate <= 0 || fin.sm.minRate >= ctx.minRate - 0.05) && !(ctx.reach && Math.hypot(v.bY, v.bZ) > ctx.reach), sm: fin.sm };
}
