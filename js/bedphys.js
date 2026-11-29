// Klappbett-Mechanik: Schwerkraft und Seilwinde, Kurbelkraft des Bedieners über den Schwenkwinkel.
// Koordinaten relativ zur Achse: d = Richtung Raum, z = nach oben (mm). Bettkoordinaten (Y, Z):
// Y = zur Wand (eingeklappt), Z = entlang des Betts. Lage bei Winkel θ (0 = eingeklappt, 90° = offen):
//   d = −Y·cosθ + Z·sinθ,   z = Y·sinθ + Z·cosθ
//
// Seilführung: je Seite ein Seil, angeschlagen am Bett (Punkt B, Bettkoordinaten), direkt nach oben auf die
// Wickelwelle W (waagerecht im Fach unter dem Deckel, Achskoordinaten). Beide Seile wickeln auf dieselbe
// Welle (links und rechts), die Welle wird über ein selbsthemmendes Getriebe 1:i mit einer abnehmbaren
// Kurbel gedreht (wie bei einer Markise).
const G = 9.81;
export const pos = (Y, Z, th) => [-Y * Math.cos(th) + Z * Math.sin(th), Y * Math.sin(th) + Z * Math.cos(th)];
export const RATIOS = [3, 5, 7, 10, 13, 16, 20, 25, 30];   // übliche Markisengetriebe-Untersetzungen

// w: { B: [Y, Z], P: [d, z], drumD, ropeD, ratio, eta, crankR }
export function winchEval(phys, w, deg) {
  const th = deg * Math.PI / 180;
  const [dc] = pos(phys.Yc, phys.Zc, th);
  const Mg = phys.mass * G * dc / 1000;                        // Nm, positiv = Bett will fallen (öffnen)
  const [dB, zB] = pos(w.B[0], w.B[1], th);
  const vd = w.P[0] - dB, vz = w.P[1] - zB, Lr = Math.hypot(vd, vz);
  const lever = -(vd / Lr * zB - vz / Lr * dB);                // mm: Schließmoment je N Seilkraft
  let T = 0, slack = false, noHold = false;
  if (Mg <= 0) slack = true;                                    // Bett will zu: Seil lose, von Hand ankippen
  else if (lever < 20) { noHold = true; T = Infinity; }         // Seil läuft (fast) durch die Achse
  else T = Mg * 1000 / lever / 2;                               // N je Seil (2 Seile)
  const r = (w.drumD + w.ropeD) / 2000;                         // Wickelradius (m)
  const Md = 2 * T * r;                                         // Moment an der Wickelwelle (Nm)
  const Rk = w.crankR / 1000;
  const lift = Md / (w.ratio * w.eta) / Rk;                     // Bett hochkurbeln (Reibung gegen dich)
  const lower = Md * w.eta / w.ratio / Rk;                      // Bett herunterkurbeln (Anhaltswert; selbsthemmend hält es von selbst)
  return { Mg, T, Md, lift, lower, lever, Lr, slack, noHold };
}

export function curve(phys, w, step = 3) {
  const out = [];
  for (let a = 0; a <= 90 + 1e-9; a += step) out.push({ a, ...winchEval(phys, w, a) });
  return out;
}

// Kennwerte über den ganzen Schwenkweg
export function winchSummary(phys, w) {
  const c = curve(phys, w, 1);
  const maxLift = Math.max(...c.map(p => p.lift)), maxLower = Math.max(...c.map(p => p.lower));
  const Ls = c.map(p => p.Lr), travel = Math.max(...Ls) - Math.min(...Ls);
  const circ = Math.PI * (w.drumD + w.ropeD);
  const drumTurns = travel / circ, crankTurns = drumTurns * w.ratio;
  const pushTo = (c.find(p => !p.slack) || { a: 90 }).a;          // bis hier muss das Bett von Hand angekippt werden
  const maxT = Math.max(...c.map(p => p.T)), maxMd = Math.max(...c.map(p => p.Md));
  return { maxLift, maxLower, travel, drumTurns, crankTurns, pushTo, maxT, maxMd, Lmin: Math.min(...Ls), Lmax: Math.max(...Ls),
    wrapW: Math.ceil(drumTurns + 3) * w.ropeD * 1.1, noHold: c.some(p => p.noHold) };
}

// kleinste übliche Untersetzung für eine Ziel-Kurbelkraft (N)
export function ratioFor(phys, w, Ftarget) {
  for (const i of RATIOS) if (winchSummary(phys, { ...w, ratio: i }).maxLift <= Ftarget) return i;
  return null;
}
