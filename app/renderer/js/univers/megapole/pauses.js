// Mégapole : où vont les membres en pause dehors (pause.js), sans 3D (vérifié par univers.test.js). Devant chaque
// lieu, six places sur le trottoir, de part et d'autre de la porte : contre la façade, ou un peu plus loin, deux par
// deux pour discuter. Le mur à taguer (une seule place) : le bout du viaduc en briques, sous le pont en treillis qui
// enjambe le canal, sur le quai ouest ; on y va à pied par les trottoirs, les passages piétons, le pont du boulevard
// (depuis la rive est) et le quai. La peinture elle-même est dans mur.js. Les bancs du square du Canal : deux places
// par banc, autour de la fontaine et le long de la promenade ; on y entre par l'angle du carrefour (rive ouest) ou par
// la promenade (rive est), on contourne la fontaine, puis on s'assied.
import { RAIL, RAIL_GAPS, LIEUX, PARK, at, toWorld, segments, rotUV, P as PT } from './plan.js';

const r2 = (v) => Math.round(v * 100) / 100;
const xz = (p) => [r2(p.x), r2(p.z)];
// Un point d'une rue : [rue, abscisse, décalage] (plan.js : at).
const P = ([key, s, off]) => xz(at(key, s, off));
// Un point du repère du boulevard : [u, v] (plan.js : P).
const Q = ([u, v]) => PT(u, v).map(r2);

// Les places devant chaque lieu, dans son repère : [x le long de la façade, distance à la façade, regard] (regard 0 :
// vers la rue ; positif : vers sa gauche quand on regarde la façade… vers +x). La porte est du côté +x (lieux.js) : on
// laisse le passage libre devant elle. Les deux premières contre la façade, puis un duo qui discute, puis le reste.
// Devant le marché, les caisses et les sacs poubelle (ville.js) occupent l'ouest du trottoir ; devant le netcafé, les
// distributeurs sont sur son flanc est.
const SPOTS = {
  netcafe: [[-1.2, 0.42, 0.35], [0.0, 0.42, -0.1], [-0.95, 1.35, 1.25], [-0.05, 1.4, -1.6], [1.2, 0.45, 0.15], [1.3, 1.35, -0.7]],
  nouilles: [[-2.3, 0.42, 0.3], [-1.2, 0.42, -0.1], [-1.9, 1.3, 1.3], [-1.0, 1.35, -1.5], [0.25, 0.45, 0.2], [0.8, 1.35, -0.8]],
  atelier: [[-3.2, 0.42, 0.3], [-2.0, 0.42, -0.1], [-2.7, 1.2, 1.3], [-1.8, 1.25, -1.5], [-0.4, 0.45, 0.15], [0.6, 1.2, -0.8]],
  marche: [[-0.35, 0.42, 0.25], [0.55, 0.42, -0.1], [-0.3, 1.35, 1.3], [0.6, 1.4, -1.5], [1.45, 0.45, 0.15], [1.65, 1.3, -0.9]],
};
// L'allée où l'on marche devant la façade (distance à la façade), entre les deux rangées.
const LANE = 0.85;

const local = (L, x, out) => toWorld(L, x, L.d / 2 + out).map(r2);
const doorX = (L) => L.w / 2 - 0.95; // le milieu de la porte (lieux.js)

// Les places devant le lieu cell : { x, z, facing } (facing : où il regarde, comme un poste).
export function spots(cell) {
  const L = LIEUX[cell];
  return SPOTS[L.id].map(([x, out, look]) => {
    const [px, pz] = local(L, x, out);
    return { x: px, z: pz, facing: r2(L.rot + look) };
  });
}
// La porte du lieu vue de la ville : just derrière la vitre (in, où il apparaît et disparaît) et devant (out).
export function door(cell) {
  const L = LIEUX[cell];
  return { in: local(L, doorX(L), -0.05), out: local(L, doorX(L), LANE) };
}
// Le trajet de la porte jusqu'à la place i : il sort, longe l'allée, puis s'y place.
export function route(cell, i) {
  const L = LIEUX[cell], [x, out] = SPOTS[L.id][i], d = door(cell);
  return [d.in, d.out, local(L, x, LANE), local(L, x, out)];
}

// ---------- Le mur à taguer ----------
// Le bout du tronçon de viaduc qui s'arrête au bord du canal (plan.js : RAIL_PIECES), tourné vers l'eau : une face de
// briques large comme le viaduc, sous le pont en treillis, au-dessus du quai ouest, que rien ne cache. FACE : son
// abscisse le long du boulevard ; la pièce peinte (PIECE) y est centrée en o (décalage depuis le boulevard), w × h
// mètres, son milieu à y.
const GAP = RAIL_GAPS.find((g) => g.key === 'canal');
const B = segments('B')[0];
export const FACE = GAP.s0;
export const PIECE = { o: r2(RAIL.off + 0.4), w: 3.1, h: 1.75, y: 1.35, s: FACE };
// Là où se tient le tagueur, à 62 cm du mur, au décalage o ; tourné vers le mur.
const STAND = 0.62;
export const WALL_FACING = r2(Math.atan2(-B.ux, -B.uz));
export const standAt = (o) => P(['B', FACE + STAND, Math.min(PIECE.o + PIECE.w / 2 - 0.3, Math.max(PIECE.o - PIECE.w / 2 + 0.3, o))]);
// Un peu en arrière, pour regarder son œuvre (sur le quai, avant le bord de l'eau).
export const admireAt = () => P(['B', FACE + 1.75, PIECE.o]);
// D'un point de la pièce (u, v entre 0 et 1, depuis son coin haut gauche vu de face) vers la scène : [x, y, z].
export function wallPoint(u, v, off = 0.02) {
  const p = at('B', FACE + off, PIECE.o - PIECE.w / 2 + u * PIECE.w);
  return [p.x, PIECE.y + PIECE.h / 2 - v * PIECE.h, p.z];
}

// Les trajets jusqu'au mur, depuis la porte de chaque lieu, par les trottoirs ([u, v] du repère du boulevard). Tous
// longent le trottoir nord du boulevard jusqu'au canal (côté rue, devant les places de pause), puis remontent le quai
// ouest jusqu'au pied du pont (QUAY).
const WALK = 3.35; // sur le trottoir nord du boulevard, entre les lampadaires et les places de pause
const QUAY = [[18.0, WALK], [18.0, 19.2]];
const TO_WALL = {
  // Le netcafé : jusqu'au coin de la rue du Métro, le passage piéton au nord du carrefour, puis le long de la place.
  netcafe: [[-5.0, WALK], [-2.9, WALK], [-2.9, 6.2], [2.35, 6.2], [3.7, WALK], ...QUAY],
  // L'atelier : vers le nord sur le trottoir de la rue du Métro, le passage piéton au sud du carrefour, puis celui
  // qui traverse le boulevard à l'est de la rue.
  atelier: [[-2.15, -8.6], [-2.3, -6.2], [2.9, -6.2], [4.6, -3.6], [4.6, WALK], ...QUAY],
  // Le bar à nouilles : vers le nord sur le trottoir de la rue de l'Est, le passage piéton à l'ouest de son
  // carrefour, puis, comme le marché, vers l'ouest sur le trottoir du boulevard, par le pont des Néons.
  nouilles: [[36.6, -6.0], [34.9, -3.7], [34.9, WALK], ...QUAY],
  marche: [[33.4, WALK], ...QUAY],
};
// Le trajet de la porte du lieu cell jusqu'au mur (la place du tagueur, au milieu de la pièce).
export function tagRoute(cell) {
  const L = LIEUX[cell], d = door(cell);
  return [d.in, d.out, ...TO_WALL[L.id].map(Q), standAt(PIECE.o)];
}

// ---------- Les bancs du square ----------
// Les places assises : { x, z, facing } (facing : où il regarde, comme un poste).
export function benches() {
  return PARK.seats.map((s) => { const [x, z] = Q([s.u, s.v]); return { x, z, facing: r2(rotUV(...s.facing)) }; });
}
// Jusqu'au square, depuis la porte de chaque lieu ([u, v]). Rive ouest : l'angle du carrefour (par les passages
// piétons) ; rive est : le trottoir sud du boulevard, par le pont, jusqu'à la promenade.
const SOUTH = -3.35; // sur le trottoir sud du boulevard
const PROM = PARK.prom[0] + 1.3; // la promenade, côté quai (devant les bancs)
const TO_PARK = {
  netcafe: [[-5.0, WALK], [-4.6, WALK], [-4.6, -3.6], [-2.3, -6.2], [2.9, -6.2], [5.0, -5.6]],
  atelier: [[-2.15, -8.6], [-2.3, -6.2], [2.9, -6.2], [5.0, -5.6]],
  marche: [[33.4, WALK], [34.9, WALK], [34.9, SOUTH], [16.0, SOUTH], [PROM, -5.4]],
  nouilles: [[36.6, -6.0], [35.4, SOUTH], [16.0, SOUTH], [PROM, -5.4]],
};
const WEST = new Set(['netcafe', 'atelier']);
// Autour de la fontaine, à 1,8 m de son axe (entre la margelle et les bancs) : de l'angle a0 à l'angle a1, par le plus
// court, un point tous les 35° au plus.
const ROUND = 1.8;
function around(a0, a1) {
  let d = ((a1 - a0) % 360 + 540) % 360 - 180;
  const n = Math.max(1, Math.ceil(Math.abs(d) / 35)), out = [];
  for (let k = 0; k <= n; k++) out.push(PARK.ring(a0 + (d * k) / n, ROUND));
  return out;
}
const edge = (a) => PARK.ring(a, PARK.fountain.plaza);
// Où l'allée diagonale croise le bord de la promenade.
const JOIN = (() => { const { fountain: f, dir } = PARK, k = (PARK.prom[0] - f.u) / dir[0]; return [PARK.prom[0], f.v + dir[1] * k]; })();
// Le trajet de la porte du lieu cell jusqu'à la place assise i (benches()) : il entre dans le square, va jusqu'au
// banc (en contournant la fontaine), puis s'assied.
export function benchRoute(cell, i) {
  const L = LIEUX[cell], d = door(cell), s = PARK.seats[i], b = PARK.benches[s.bench], E = PARK.entries;
  const pts = [...TO_PARK[L.id]];
  if (b.ring != null) {
    // Un banc de la placette : par l'entrée de l'allée diagonale (rive ouest) ou par la promenade et l'allée (rive est).
    if (WEST.has(L.id)) pts.push(edge(E.gate), ...around(E.gate, b.ring));
    else pts.push([PROM, JOIN[1]], JOIN, edge(E.pont), ...around(E.pont, b.ring));
  } else {
    // Un banc de la promenade : la rive ouest y arrive en traversant la placette, puis l'allée jusqu'à la promenade.
    if (WEST.has(L.id)) pts.push(edge(E.gate), ...around(E.gate, E.pont), edge(E.pont), JOIN, [PROM, JOIN[1]]);
    pts.push([PROM, s.v], [b.u + b.facing[0] * 0.7, s.v]);
  }
  return [d.in, d.out, ...pts.map(Q), Q([s.u, s.v])];
}
