// Klappbett-Mechanik: Schwerkraft und Seilzug mit Linearantrieb.
// Koordinaten relativ zur Achse: d = Richtung Raum, z = nach oben (mm). Bettkoordinaten (Y, Z):
// Y = zur Wand (eingeklappt), Z = entlang des Betts. Lage bei Winkel θ (0 = eingeklappt, 90° = offen):
//   d = −Y·cosθ + Z·sinθ,   z = Y·sinθ + Z·cosθ
//
// Seilführung: je Seite ein Seil, angeschlagen am Bett (Punkt B, Bettkoordinaten), nach oben über eine
// Umlenkrolle P (oben hinten im Bettschrank, Achskoordinaten), waagerecht zur Eckseite, durch die Seitenwand
// in den Eckschrank (Blindbereich an der Wand), dort über eine Rolle nach unten zum Linearantrieb.
// Der Antrieb zieht über einen losen Block mit k Strängen „ins Schnelle“: Seilweg = k × Antriebsweg,
// Antriebskraft = k × Seilkraft. Ein Antrieb mit Seilwaage für beide Seile oder je Seite ein Antrieb.
const G = 9.81;
export const pos = (Y, Z, th) => [-Y * Math.cos(th) + Z * Math.sin(th), Y * Math.sin(th) + Z * Math.cos(th)];

// Rollen im Kraftweg: obere Umlenkung, Umlenkung in den Eckschrank, Umlenkung nach unten, (k − 1) im Block
export const sheaves = k => 3 + Math.max(0, k - 1);

// a: { B: [Y, Z], P: [d, z], k, count, eta }
export function liftEval(phys, a, deg) {
  const th = deg * Math.PI / 180;
  const [dc] = pos(phys.Yc, phys.Zc, th);
  const Mg = phys.mass * G * dc / 1000;                        // Nm, positiv = Bett will fallen (öffnen)
  const [dB, zB] = pos(a.B[0], a.B[1], th);
  const vd = a.P[0] - dB, vz = a.P[1] - zB, Lr = Math.hypot(vd, vz);
  const lever = -(vd / Lr * zB - vz / Lr * dB);                // mm: Schließmoment je N Seilkraft
  let T = 0, slack = false, noHold = false;
  if (Mg <= 0) slack = true;                                    // Bett fällt nicht von selbst: anschieben
  else if (lever < 20) { noHold = true; T = Infinity; }         // Seil läuft (fast) durch die Achse
  else T = Mg * 1000 / lever / 2;                               // N je Seil
  const perAct = a.count >= 2 ? T : 2 * T;                     // Last je Antrieb (1 Antrieb: Seilwaage)
  const ek = Math.pow(a.eta, sheaves(a.k));
  const F = perAct * a.k / ek;                                  // Antrieb zieht zu (Reibung dagegen)
  const Fdown = perAct * a.k * ek;                              // Antrieb lässt ab (Reibung hilft)
  return { Mg, T, F, Fdown, lever, Lr, slack, noHold };
}

export function curve(phys, a, step = 3) {
  const out = [];
  for (let d = 0; d <= 90 + 1e-9; d += step) out.push({ a: d, ...liftEval(phys, a, d) });
  return out;
}

export function liftSummary(phys, a) {
  const c = curve(phys, a, 1);
  const Ls = c.map(p => p.Lr), travel = Math.max(...Ls) - Math.min(...Ls);
  const actTravel = travel / a.k;
  const pushTo = (c.find(p => !p.slack) || { a: 90 }).a;      // bis hier fällt das Bett nicht von selbst
  // Seil zieht im letzten Stück vor dem Schließen nicht mehr zu (Hebel ≤ 0)
  let pullTo = 0;
  for (const p of c) { if (p.lever <= 20) pullTo = p.a; else break; }
  const fin = c.filter(p => Number.isFinite(p.F));
  return { maxF: Math.max(...c.map(p => p.F)), maxFdown: Math.max(...fin.map(p => p.Fdown), 0), maxT: Math.max(...c.map(p => p.T)),
    travel, actTravel, reserve: a.stroke - actTravel, pushTo, pullTo, manual: Math.max(pushTo, pullTo),
    Lmin: Math.min(...Ls), Lmax: Math.max(...Ls), noHold: c.some(p => p.noHold) };
}

// kleinste Übersetzung k, bei der der Seilweg in den Hub passt
export function kFor(travel, stroke) {
  for (let k = 1; k <= 6; k++) if (travel / k <= stroke - 10) return k;
  return null;
}

// Seilanordnung optimieren: Anschlag am Bett (Anteil der Bettlänge) und Lage der oberen Umlenkrolle.
// Bedingungen: Seilweg passt in k × Hub (k automatisch kleinstmöglich), Antriebskraft ≤ Nennkraft.
// Ziel: kleinster Handbereich, dann größte Kraftreserve.
// ctx: { phys, makeB(f) -> [Y,Z], pd: [min,max], pz, count, eta, stroke, force }
export function optimizeLift(ctx) {
  let best = null;
  for (let f = 0.1; f <= 1.0001; f += 0.02) for (let i = 0; i <= 10; i++) {
    const Pd = ctx.pd[0] + (ctx.pd[1] - ctx.pd[0]) * i / 10;
    const base = { B: ctx.makeB(f), P: [Pd, ctx.pz], count: ctx.count, eta: ctx.eta, stroke: ctx.stroke, k: 1 };
    const pre = liftSummary(ctx.phys, base);
    const k = kFor(pre.travel, ctx.stroke); if (!k) continue;
    const a = { ...base, k }, sm = liftSummary(ctx.phys, a);
    if (sm.noHold) continue;
    const over = Math.max(0, sm.maxF - ctx.force);
    const score = over * 10 + sm.manual * 200 + sm.maxF / ctx.force * 100 + sm.reserve * 0.05;
    if (!best || score < best.score) best = { score, f, Pd, k, sm };
  }
  return best;
}
