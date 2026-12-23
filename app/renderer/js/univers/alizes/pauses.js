// Les Alizés : où vont les membres en pause dehors (pause.js, breaks.js), sans 3D (vérifié par pauses.test.js).
// Devant chaque lieu, six places sur le sable (aux bungalows, sur les terrasses) : contre la façade, ou un peu plus
// loin, deux par deux pour discuter. Au fond de la plage, entre le poste de secours et la paillote, le château de
// sable : le « mur » de l'île, un seul bâtisseur à la fois (chateau.js le bâtit). Les transats, entre la paillote et
// l'école de surf, et les serviettes, au bord du terrain de volley : les bancs de l'île. Et ses activités à elle : la baignade
// (avec une bouée, dans le lagon devant le château), les deux hamacs (entre les cocotiers de la rive ouest), la
// pêche sur les rochers (au pied de la falaise) et le beach-volley (sur la plage ouest, jusqu'à quatre).
// On y va par la plage : un chemin le long de l'eau, des rochers de pêche à l'ouest jusqu'au pied du ponton des
// bungalows à l'est ; chaque lieu y descend par sa porte (les bungalows, par leurs terrasses, le passage entre deux
// cases et le ponton), chaque place s'y rattache.
import { LIEUX, PAUSES, toWorld } from './plan.js';

const r2 = (v) => Math.round(v * 100) / 100;
// Un point : [x, z], ou [x, z, y] quand il est en hauteur (terrasse, ponton, rocher) ou dans l'eau.
const pt = (x, z, y = 0) => (y ? [r2(x), r2(z), r2(y)] : [r2(x), r2(z)]);

// ---------- Le chemin de la plage ----------
// D'ouest en est : les rochers de pêche, les hamacs, la cabane, le terrain de volley (qu'on longe côté eau), le poste
// de secours, le château, la paillote, le bout du ponton, les transats, l'école de surf, la plage est, et le pied du
// ponton des bungalows.
export const COURT = PAUSES.volley;
// Le long du terrain de volley, côté eau (son repère : x le long du terrain, z vers l'eau).
const courtSide = (lx) => toWorld(COURT, lx, COURT.W / 2 + 0.85).map(r2);
export const BEACH = {
  rochers: [-26.8, 16.4], w2: [-25.5, 13.8], hamacs: [-24.6, 9.6], w4: [-23.4, 4.4], cabane: [-22.8, -1.6],
  volleyW: courtSide(-COURT.L / 2 - 0.8), volley: courtSide(0), volleyE: courtSide(COURT.L / 2 + 0.6), poste: [-15.0, -11.4],
  chateau: [-11.6, -12.9], paillote: [-1.9, -13.0], ponton: [2.0, -13.1], transats: [3.4, -13.3], surf: [8.9, -13.0],
  e1: [14.4, -12.9], e2: [16.4, -12.4], e3: [19.6, -10.8], e4: [21.5, -6.6], e5: [23.0, -2.6], e6: [24.0, 1.2], bungalows: [24.4, 3.6],
};
const ORDER = Object.keys(BEACH);
const at = (k) => ORDER.indexOf(k);
// Le chemin entre deux de ses points (par leur nom), dans le sens où on le parcourt.
function along(a, b) {
  const i = at(a), j = at(b);
  const keys = i <= j ? ORDER.slice(i, j + 1) : ORDER.slice(j, i + 1).reverse();
  return keys.map((k) => BEACH[k]);
}

// ---------- Les lieux ----------
// Les places devant chaque lieu, dans son repère : [x le long de la façade, distance au centre, regard] (regard 0 :
// vers l'avant ; positif : vers sa gauche quand on regarde la façade). Les deux premières contre la façade, puis un
// duo qui discute, puis le reste ; on laisse libres la porte (ou l'escalier), le râtelier de planches, les panneaux.
const SPOTS = {
  paillote: [[-3.3, 3.55, 0.25], [-2.4, 3.55, -0.1], [-3.1, 4.4, 1.25], [-2.2, 4.45, -1.5], [0.6, 3.6, 0.15], [1.3, 4.45, -0.8]],
  surf: [[-1.2, 2.8, 0.2], [-0.2, 2.8, -0.15], [-1.1, 3.75, 1.3], [-0.2, 3.8, -1.5], [1.5, 2.8, 0.1], [1.9, 3.75, -0.6]],
  peche: [[-1.9, 2.95, 0.25], [-1.0, 2.95, -0.1], [-1.8, 3.85, 1.3], [-0.9, 3.9, -1.5], [1.3, 2.95, 0.1], [1.5, 3.95, -0.6]],
};
// La porte : [x le long de la façade, dedans (distance au centre), dehors (l'allée entre les deux rangées), hauteur du
// plancher]. La paillote : en haut de son escalier, devant le comptoir ; l'école de surf : sa grande porte roulante ;
// la cabane : sa porte.
const DOORS = { paillote: [2.1, 2.75, 4.0, 0.35], surf: [-0.6, 1.9, 3.25, 0.2], peche: [0.6, 1.8, 3.4, 0.3] };
// Là où chaque lieu rejoint le chemin de la plage.
const JOIN = { paillote: 'paillote', surf: 'surf', peche: 'cabane', bungalows: 'bungalows' };

// Les bungalows : les terrasses (plancher à DECK), les cases (B, celle du milieu, a la porte), le ponton (à PONTON).
const DECK = 1.08, PONTON = 0.9;
const HUTS = LIEUX[3].huts;
// Deux places par terrasse (à l'ouest de la porte ; la chaise longue est à l'est), [x, z, regard] depuis la case ;
// d'abord la case du milieu, puis celle de l'ouest, puis celle de l'est.
const HUT_SPOTS = [[-1.35, 1.95, 0.25], [-0.55, 2.0, -0.2]];
const HUT_ORDER = [1, 1, 0, 0, 2, 2];
// L'allée de chaque terrasse, entre la case et la chaise longue (z depuis la case).
const HUT_LANE = [1.3, 1.2, 1.2];
const bungalowDoor = () => { const [x, z] = HUTS[1]; return { in: pt(x - 0.4, z + 0.4, DECK), out: pt(x - 0.4, z + 1.2, DECK) }; };
// Des terrasses au chemin de la plage : vers l'est, le passage entre la case du milieu et celle de l'est, le ponton,
// puis la plage.
const HUT_GAP = (HUTS[1][0] + HUTS[2][0]) / 2;
const TO_BEACH_BUNGALOWS = [pt(HUT_GAP, 7.85, DECK), pt(HUT_GAP, 4.6, DECK), pt(HUT_GAP, 3.92, PONTON), pt(22.6, 3.6, PONTON)];

const local = (L, x, out, y = 0) => { const [px, pz] = toWorld(L, x, out); return pt(px, pz, y); };

// Les places devant le lieu cell : { x, z, y, facing } (facing : où il regarde, comme un poste).
export function spots(cell) {
  const L = LIEUX[cell];
  if (L.id === 'bungalows') {
    return HUT_ORDER.map((h, i) => {
      const [hx, hz] = HUTS[h], [sx, sz, look] = HUT_SPOTS[i % 2];
      return { x: r2(hx + sx), z: r2(hz + sz), y: DECK, facing: look };
    });
  }
  return SPOTS[L.id].map(([x, out, look]) => {
    const [px, pz] = local(L, x, out);
    return { x: px, z: pz, y: 0, facing: r2(L.rot + look) };
  });
}
// La porte du lieu vue de dehors : juste derrière (in, où il apparaît et disparaît) et devant (out).
export function door(cell) {
  const L = LIEUX[cell];
  if (L.id === 'bungalows') return bungalowDoor();
  const [x, inZ, outZ, floor] = DOORS[L.id];
  return { in: local(L, x, inZ, floor), out: local(L, x, outZ) };
}
// Le trajet de la porte jusqu'à la place i : il sort, longe l'allée, puis s'y place.
export function route(cell, i) {
  const L = LIEUX[cell], d = door(cell);
  if (L.id === 'bungalows') {
    const s = spots(cell)[i], h = HUT_ORDER[i], lane = r2(HUTS[h][1] + HUT_LANE[h]);
    const via = h === 0 ? [pt(15.6, 8.3, DECK)] : h === 2 ? [pt(HUT_GAP, 7.85, DECK)] : [];
    return [d.in, d.out, ...via, pt(s.x, lane, DECK), pt(s.x, s.z, DECK)];
  }
  const [x, out] = SPOTS[L.id][i], lane = DOORS[L.id][2];
  return [d.in, d.out, local(L, x, lane), local(L, x, out)];
}
// De la porte du lieu cell jusqu'au point du chemin de la plage nommé to.
function toBeach(cell, to) {
  const L = LIEUX[cell], d = door(cell);
  return [d.in, d.out, ...(L.id === 'bungalows' ? TO_BEACH_BUNGALOWS : []), ...along(JOIN[L.id], to)];
}
// Celui des deux points du chemin (a à l'ouest, b à l'est) par lequel on arrive en venant du lieu cell.
const side = (cell, a, b) => (at(JOIN[LIEUX[cell].id]) <= at(a) ? a : b);

// ---------- Le château de sable (le « mur » de l'île) ----------
// Au fond de la plage ; le bâtisseur s'agenouille au nord-ouest, tourné vers toi (le sud-est), à STAND du centre ; il
// se décale le long de son côté (o : de sa droite, négatif, à sa gauche) pour suivre ce qu'il bâtit.
export const CASTLE = { x: PAUSES.chateau[0], z: PAUSES.chateau[1], r: 0.85 };
const STAND = 1.0, BACK = [-Math.SQRT1_2, -Math.SQRT1_2], ACROSS = [Math.SQRT1_2, -Math.SQRT1_2];
export const WALL_FACING = r2(Math.PI / 4);
// Le décalage o d'un point du château le long du côté du bâtisseur.
export const offsetOf = (x, z) => (x - CASTLE.x) * ACROSS[0] + (z - CASTLE.z) * ACROSS[1];
export const standAt = (o) => {
  const k = Math.min(0.45, Math.max(-0.45, o));
  return pt(CASTLE.x + BACK[0] * STAND + ACROSS[0] * k, CASTLE.z + BACK[1] * STAND + ACROSS[1] * k);
};
// Un peu en arrière, debout, pour regarder son œuvre.
export const admireAt = () => pt(CASTLE.x + BACK[0] * 2.0, CASTLE.z + BACK[1] * 2.0);
// Du chemin de la plage au château : on le contourne par l'ouest (entre lui et le poste de secours).
const CASTLE_WEST = pt(-11.5, -14.4);
export function tagRoute(cell) {
  return [...toBeach(cell, 'chateau'), CASTLE_WEST, standAt(0)];
}

// ---------- Les transats et les serviettes (les bancs de l'île) ----------
// Quatre transats côte à côte, tournés vers le lagon (le sud) : on s'y adosse, les jambes allongées. On y entre par
// les allées entre eux (la première pour les deux de l'ouest, la troisième pour les deux de l'est ; un parasol au fond
// de chacune). Deux serviettes au bord du terrain de volley : on s'y allonge, le long du terrain.
const T = PAUSES.transats, TRANSAT_SEAT = -0.05, TRANSAT_HIPS = 0.2;
const aisle = (i) => r2(i < 2 ? (T.xs[0] + T.xs[1]) / 2 : (T.xs[2] + T.xs[3]) / 2);
// Les parasols, au fond des deux allées : [x, z].
export const PARASOLS = [[aisle(0), r2(T.z - 1.2)], [aisle(2), r2(T.z - 1.2)]];
export function benches() {
  return [
    ...T.xs.map((x) => ({ x, z: r2(T.z - TRANSAT_HIPS), y: TRANSAT_SEAT, facing: 0, pose: 'recline' })),
    ...PAUSES.serviettes.map(([x, z, f]) => ({ x, z, y: 0, facing: f, pose: 'lie' })),
  ];
}
// On va aux serviettes en contournant le terrain par son bout ouest, puis le long de son côté nord-ouest (entre lui et
// les pieds de ceux qui sont allongés) : [x, z du terrain].
const TOWEL_WAY = [-(COURT.L / 2 + 0.6), -(COURT.W / 2 + 0.45)];
export function benchRoute(cell, i) {
  const b = benches()[i];
  if (b.pose === 'recline') {
    const x = aisle(i);
    return [...toBeach(cell, 'transats'), pt(x, T.z + 1.3), pt(x, b.z + 0.3), pt(b.x, b.z, b.y)];
  }
  // (Le long du terrain, jusqu'en face de sa serviette.)
  const [ax, az] = TOWEL_WAY, lx = (b.x - COURT.x) * Math.cos(COURT.rot) - (b.z - COURT.z) * Math.sin(COURT.rot);
  return [...toBeach(cell, 'volleyW'), courtPt(ax, az), courtPt(lx, az), pt(b.x, b.z)];
}

// ---------- Les activités de l'île ----------
// La baignade : trois places dans le lagon, devant le château (on y entre à pied, la bouée à la taille : on s'enfonce
// jusqu'à la taille, SWIM_Y) ; tourné vers toi.
const SWIM_Y = -0.75;
const swimPlaces = () => PAUSES.baignade.map(([x, z], i) => ({ x, z, y: SWIM_Y, facing: r2(Math.PI / 4 + (i - 1) * 0.35) }));
function swimRoute(cell, i) {
  const [x, z] = PAUSES.baignade[i];
  const from = side(cell, 'chateau', 'paillote');
  return [...toBeach(cell, from), pt(x, -12.95), pt(x, -11.2), pt(x, -10.1, -0.4), pt(x, z, SWIM_Y)];
}
// Les hamacs : allongé, les pieds vers le second cocotier, le bassin un peu vers lui (le haut du corps est plus long
// que les jambes) ; on y monte par le côté de la plage.
const HAMMOCK_Y = 0.5;
function hammock(i) {
  const [[ax, az], [bx, bz]] = PAUSES.hamacs[i];
  const n = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / n, uz = (bz - az) / n;
  const hx = (ax + bx) / 2 + ux * 0.12, hz = (az + bz) / 2 + uz * 0.12;
  // Le côté de la plage (l'est) : la perpendiculaire qui va vers +x.
  const [px, pz] = uz >= 0 ? [uz, -ux] : [-uz, ux];
  return { seat: pt(hx, hz, HAMMOCK_Y), facing: r2(Math.atan2(ux, uz)), side: pt(hx + px * 0.75, hz + pz * 0.75) };
}
const hammockPlaces = () => PAUSES.hamacs.map((_, i) => { const h = hammock(i); return { x: h.seat[0], z: h.seat[1], y: HAMMOCK_Y, facing: h.facing, sit: true, pose: 'lie' }; });
// (Vers le premier, on passe au sud du cocotier du milieu.)
const HAMMOCK_VIA = [[pt(-27.4, 7.0)], []];
const hammockRoute = (cell, i) => [...toBeach(cell, 'hamacs'), ...HAMMOCK_VIA[i], hammock(i).side, hammock(i).seat];
// La pêche : assis au bord de deux rochers, au pied de la falaise, les jambes au-dessus de l'eau, tourné vers le
// lagon ; on y grimpe depuis la plage (le second, par le premier).
const FISH = [
  { seat: pt(-25.75, 18.45, 0.36), facing: r2(Math.PI / 2 + 0.25), climb: [pt(-26.2, 17.4, 0.2)] },
  { seat: pt(-24.85, 21.55, 0.42), facing: r2(Math.PI / 2 + 0.55), climb: [pt(-26.2, 17.4, 0.2), pt(-26.3, 18.9, 0.92), pt(-25.6, 20.5, 0.95)] },
];
const fishPlaces = () => FISH.map((f) => ({ x: f.seat[0], z: f.seat[1], y: f.seat[2], facing: f.facing, sit: true }));
const fishRoute = (cell, i) => [...toBeach(cell, 'rochers'), ...FISH[i].climb, FISH[i].seat];
// Le beach-volley : quatre places, deux de chaque côté du filet (les deux premières face à face), tournées vers lui ;
// on longe le terrain côté eau, puis on y entre.
const VOLLEY = [[-1.7, -0.65], [1.7, 0.65], [-1.7, 0.65], [1.7, -0.65]];
const courtPt = (lx, lz) => { const [x, z] = toWorld(COURT, lx, lz); return pt(x, z); };
// Le regard de chaque côté : vers le filet (le +x du terrain pour ceux de l'ouest).
const towardNet = (lx) => r2(lx < 0 ? Math.atan2(Math.cos(COURT.rot), -Math.sin(COURT.rot)) : Math.atan2(-Math.cos(COURT.rot), Math.sin(COURT.rot)));
const volleyPlaces = () => VOLLEY.map(([lx, lz]) => { const [x, z] = courtPt(lx, lz); return { x, z, y: 0, facing: towardNet(lx) }; });
const volleyRoute = (cell, i) => { const [lx, lz] = VOLLEY[i]; return [...toBeach(cell, 'volley'), courtPt(lx, COURT.W / 2 + 0.85), courtPt(lx, lz)]; };

// Les activités de l'île, pour breaks.js (sans ce qui s'anime : le ballon du volley est ajouté par decor.js). Ce
// qu'on fait dans un hamac : se reposer (le plus souvent), écouter de la musique ou regarder son téléphone.
export const EXTRAS = {
  swim: { places: swimPlaces, route: swimRoute },
  hamac: { places: hammockPlaces, route: hammockRoute, acts: ['bench', 'bench', 'music', 'phone'] },
  peche: { places: fishPlaces, route: fishRoute, acts: ['fish'] },
  volley: { places: volleyPlaces, route: volleyRoute },
};
// Devant son lieu : une noix de coco plutôt qu'une cigarette.
export const DEHORS = ['coco', 'music', 'phone'];
