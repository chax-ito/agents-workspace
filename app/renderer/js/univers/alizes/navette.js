// La navette des Alizés, sans 3D (vérifiée par navette.test.js ; decor.js la fait voguer) : elle suit l'horloge du
// PC (l'heure locale, pas celle du curseur de l'heure du monde). Toutes les 20 minutes (à l'heure pile, à 20 et à 40), elle est à quai à
// l'embarcadère ; elle y reste trois minutes, puis s'en va : elle s'écarte du quai, vire vers l'est et file vers le
// large, hors de vue. Elle revient pour le départ suivant : elle arrive du large et vient se ranger le long du quai.
// Entre les deux, la mer est vide.
import { NAVETTE } from './plan.js';

export const CYCLE = 20 * 60; // secondes entre deux départs
export const DOCKED = 3 * 60; // à quai
export const SAIL = 55; // le temps d'arriver, ou de partir

// Où en est la navette, sec secondes après minuit (ou n'importe quelle origine multiple de CYCLE) : phase (quai,
// depart, large, arrivee) et k, l'avancement dans la phase (0 à 1).
export function phaseAt(sec) {
  const c = ((sec % CYCLE) + CYCLE) % CYCLE;
  if (c < DOCKED) return { phase: 'quai', k: c / DOCKED };
  if (c < DOCKED + SAIL) return { phase: 'depart', k: (c - DOCKED) / SAIL };
  if (c >= CYCLE - SAIL) return { phase: 'arrivee', k: (c - (CYCLE - SAIL)) / SAIL };
  return { phase: 'large', k: (c - DOCKED - SAIL) / (CYCLE - DOCKED - 2 * SAIL) };
}
// Les secondes jusqu'au prochain départ.
export function untilDeparture(sec) {
  const c = ((sec % CYCLE) + CYCLE) % CYCLE;
  return c < DOCKED ? DOCKED - c : CYCLE - c + DOCKED;
}

// Ses trajets ([x, z]) : en partant, elle avance, proue devant, le long du quai, vire à l'est puis file vers le sud-est
// ; en arrivant, elle vient du sud-est et se range le long du quai par le sud. Les derniers points sont hors du sol
// peint (au-delà, le large uni : elle y disparaît).
const D = [NAVETTE.x, NAVETTE.z];
export const DEPART = [D, [62, 11.5], [72, 13], [88, 26], [118, 46]];
export const ARRIVEE = [[118, 54], [88, 40], [68, 30.5], [60.4, 22.2], D];
// Le cap à quai : la proue (le +x de la navette) vers…
export const DOCK_HEADING = [Math.cos(NAVETTE.rot), -Math.sin(NAVETTE.rot)];

// Un point d'une courbe de Catmull-Rom passant par pts, à u (0 à 1), et sa direction : { x, z, dx, dz }.
export function along(pts, u) {
  const n = pts.length - 1, f = Math.min(n - 1e-9, Math.max(0, u * n)), i = Math.floor(f), t = f - i;
  const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(n, i + 2)];
  const c = (a, b, cc, d) => 0.5 * (2 * b + (-a + cc) * t + (2 * a - 5 * b + 4 * cc - d) * t * t + (-a + 3 * b - 3 * cc + d) * t * t * t);
  const g = (a, b, cc, d) => 0.5 * ((-a + cc) + 2 * (2 * a - 5 * b + 4 * cc - d) * t + 3 * (-a + 3 * b - 3 * cc + d) * t * t);
  const dx = g(p0[0], p1[0], p2[0], p3[0]), dz = g(p0[1], p1[1], p2[1], p3[1]), l = Math.hypot(dx, dz) || 1;
  return { x: c(p0[0], p1[0], p2[0], p3[0]), z: c(p0[1], p1[1], p2[1], p3[1]), dx: dx / l, dz: dz / l };
}

// Où est la navette à sec : { visible, x, z, yaw (sa rotation.y), speed (0 à 1, pour son sillage) }. Elle accélère en
// partant, ralentit en arrivant ; près du quai, son cap rejoint celui qu'elle a à quai.
const yawOf = (dx, dz) => Math.atan2(-dz, dx);
export function boatAt(sec) {
  const { phase, k } = phaseAt(sec);
  const dock = { visible: true, x: D[0], z: D[1], yaw: NAVETTE.rot, speed: 0 };
  if (phase === 'quai') return dock;
  if (phase === 'large') return { ...dock, visible: false };
  const u = phase === 'depart' ? k * k : 1 - (1 - k) * (1 - k);
  const p = along(phase === 'depart' ? DEPART : ARRIVEE, u);
  // Près du quai (le premier cinquième du départ, le dernier de l'arrivée), le cap glisse vers celui d'à quai.
  const near = phase === 'depart' ? 1 - Math.min(1, u / 0.2) : 1 - Math.min(1, (1 - u) / 0.2);
  let yaw = yawOf(p.dx, p.dz), d = NAVETTE.rot - yaw;
  d = Math.atan2(Math.sin(d), Math.cos(d));
  yaw += d * near * near;
  return { visible: true, x: p.x, z: p.z, yaw, speed: phase === 'depart' ? k : 1 - k };
}
