// Klappbett-Mechanik: Schwerkraft und Seilzug mit Flaschenzug, Handkraft des Bedieners über den Schwenkwinkel.
// Koordinaten relativ zur Achse: d = Richtung Raum, z = nach oben (mm). Bettkoordinaten (Y, Z):
// Y = zur Wand (eingeklappt), Z = entlang des Betts. Lage bei Winkel θ (0 = eingeklappt, 90° = offen):
//   d = −Y·cosθ + Z·sinθ,   z = Y·sinθ + Z·cosθ
//
// Seilführung: je Seite ein Seil, angeschlagen am Bett (Punkt B, Bettkoordinaten), nach oben über eine
// Umlenkrolle P (fest im Korpus, Achskoordinaten), dann waagerecht über dem Bettkasten zur Seilwaage am
// losen Block des Flaschenzugs (n tragende Stränge). Das Bedienseil verlässt den festen Block, wird seitlich
// aus dem Korpus geführt und über eine Rolle nach unten gelegt.
const G = 9.81;
export const pos = (Y, Z, th) => [-Y * Math.cos(th) + Z * Math.sin(th), Y * Math.sin(th) + Z * Math.cos(th)];

// Rollen im Weg des Bedienseils: (n − 1) Rollen im Flaschenzug + Austritt seitlich + Umlenkung nach unten,
// dazu die obere Umlenkrolle der Bettseile
export const sheaves = n => Math.max(0, n - 1) + 2 + 1;

// rope: { B: [Y, Z], P: [d, z], n, eta }
export function ropeEval(phys, rope, deg) {
  const th = deg * Math.PI / 180;
  const [dc] = pos(phys.Yc, phys.Zc, th);
  const Mg = phys.mass * G * dc / 1000;                        // Nm, positiv = Bett will fallen (öffnen)
  const [dB, zB] = pos(rope.B[0], rope.B[1], th);
  const vd = rope.P[0] - dB, vz = rope.P[1] - zB, Lr = Math.hypot(vd, vz);
  const lever = -(vd / Lr * zB - vz / Lr * dB);                // mm: Schließmoment je N Seilkraft
  let T = 0, slack = false, noHold = false;
  if (Mg <= 0) slack = true;                                    // Bett will zu: Seil lose, von Hand anschieben
  else if (lever < 20) { noHold = true; T = Infinity; }         // Seil läuft (fast) durch die Achse
  else T = Mg * 1000 / lever / 2;                               // N je Seil (2 Seile)
  const W = 2 * T;                                              // Last am losen Block (Seilwaage)
  const k = sheaves(rope.n), ek = Math.pow(rope.eta, k);
  const lift = W / (rope.n * ek);                               // Bett hochziehen (Reibung gegen den Bediener)
  const lower = W * ek / rope.n;                                // Bett ablassen (Reibung hilft halten)
  return { Mg, T, W, lift, lower, lever, Lr, slack, noHold };
}

export function curve(phys, rope, step = 3) {
  const out = [];
  for (let a = 0; a <= 90 + 1e-9; a += step) out.push({ a, ...ropeEval(phys, rope, a) });
  return out;
}

// Kennwerte über den ganzen Schwenkweg
export function ropeSummary(phys, rope) {
  const c = curve(phys, rope, 1);
  const maxLift = Math.max(...c.map(p => p.lift)), maxLower = Math.max(...c.map(p => p.lower));
  const Ls = c.map(p => p.Lr), travel = Math.max(...Ls) - Math.min(...Ls);
  const pushTo = (c.find(p => !p.slack) || { a: 90 }).a;          // bis hier muss das Bett von Hand angekippt werden
  const maxW = Math.max(...c.map(p => p.W));
  return { maxLift, maxLower, travel, handTravel: travel * rope.n, pushTo, maxW, Lmin: Math.min(...Ls), Lmax: Math.max(...Ls), noHold: c.some(p => p.noHold) };
}

// nötige Strangzahl für eine Ziel-Handkraft (N) beim Hochziehen
export function strandsFor(phys, rope, Ftarget) {
  for (let n = 1; n <= 40; n++) if (ropeSummary(phys, { ...rope, n }).maxLift <= Ftarget) return n;
  return null;
}
