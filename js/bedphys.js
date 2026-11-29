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
