// Le plan de la ville de Mégapole, sans 3D (lu par la fiche, le sol peint, la ville et les bâtiments) : « Les Deux
// Rives ». Un canal coupe la ville du nord au sud ; le boulevard le passe sur un pont, le viaduc du train aérien sur un
// pont en treillis (dessous, sur le quai ouest, le mur à taguer). Rive ouest : la place du chef, ouverte sur l'eau, ses
// services, le netcafé et l'atelier de part et d'autre de la rue du Métro. Rive est : le marché de nuit au bord du
// quai, le bar à nouilles, la rue de l'Est.
// Repère : x vers l'est, z vers le sud (la caméra regarde depuis le sud-est). Le plan se dessine dans le repère du
// boulevard : u le long du boulevard (vers l'est-nord-est), v vers le nord (à sa gauche) ; P(u, v) donne le point de
// la ville. Rien de ce qu'on doit voir ne tourne le dos à la caméra : les façades regardent le sud ou l'est.

// Le repère du boulevard : sa direction (U) et sa gauche (N, le nord).
const UX = 0.92729, UZ = -0.37435, NX = UZ, NZ = -UX;
export const P = (u, v) => [u * UX + v * NX, u * UZ + v * NZ];
export const UV = (x, z) => [x * UX + z * UZ, x * NX + z * NZ];
// La rotation (autour de y) d'un objet dont le +z local regarde vers (du, dv), dans le repère du boulevard.
export const rotUV = (du, dv) => Math.atan2(du * UX + dv * NX, du * UZ + dv * NZ);
const pts = (...a) => a.map(([u, v]) => P(u, v));

// Les rues : ligne médiane (points [x, z]), largeur de la chaussée, largeur de chaque trottoir. Le boulevard commence
// en u = BU0 : au point u du boulevard, son abscisse vaut u - BU0. La rue du Métro et la rue de l'Est vont du nord au
// sud (leur gauche est donc l'est).
export const BU0 = -45;
export const ROADS = {
  B: { name: 'Boulevard des Néons', pts: pts([BU0, 0], [64, 0]), w: 5.2, walk: 2.2 },
  R: { name: 'Rue du Métro', pts: pts([-1.8, 41.4], [0, 0], [1.6, -32]), w: 3.6, walk: 1.6 },
  E: { name: 'Rue de l’Est', pts: pts([38.7, 40], [39.4, -30]), w: 3.2, walk: 1.4 },
  A: { name: 'Ruelle des Chats', pts: pts([-20.85, 5.0], [-20.85, 24.0], [-22.2, 38]), w: 2.4, walk: 0, alley: true },
};
// Le bord des trottoirs du boulevard, de part et d'autre de son axe.
export const B_EDGE = ROADS.B.w / 2 + ROADS.B.walk;

// Le sol peint de la ville (au-delà, la nuit), dans le repère du boulevard ; ses coins dans la ville.
export const GROUND = { u0: -30, u1: 50, v0: -24, v1: 38 };
GROUND.corners = pts([GROUND.u0, GROUND.v0], [GROUND.u1, GROUND.v0], [GROUND.u1, GROUND.v1], [GROUND.u0, GROUND.v1]);
export const inGround = (x, z) => { const [u, v] = UV(x, z); return u > GROUND.u0 && u < GROUND.u1 && v > GROUND.v0 && v < GROUND.v1; };

// Le canal, du nord au sud, droit : son axe (u), la largeur de l'eau, celle de chaque quai, le niveau de l'eau (sous
// la rue), le pont du boulevard (de bord de trottoir à bord de trottoir) et la passerelle au sud (son axe en v, sa
// largeur). La péniche-bar est amarrée au quai ouest, entre la passerelle et le pont.
export const CANAL = { u: 22.2, w: 6, quay: 2.0, y: -0.85, foot: -15.5, footW: 2.0 };
CANAL.water = [CANAL.u - CANAL.w / 2, CANAL.u + CANAL.w / 2];
CANAL.quays = [CANAL.water[0] - CANAL.quay, CANAL.water[1] + CANAL.quay];
CANAL.boat = { u: CANAL.water[0] + 1.45, v0: -13.4, v1: -6.2, w: 2.4 };
// Un point est dans l'eau (ni sur le pont du boulevard, ni sur la passerelle).
export function inWater(x, z) {
  const [u, v] = UV(x, z);
  if (u <= CANAL.water[0] || u >= CANAL.water[1] || v <= GROUND.v0 || v >= GROUND.v1) return false;
  return Math.abs(v) > B_EDGE && Math.abs(v - CANAL.foot) > CANAL.footW / 2;
}

// Le viaduc du train aérien, à la manière des viaducs de briques de Tokyo : parallèle au boulevard, derrière la place
// et les lieux, assez bas pour rester dans le cadre de la vue d'ensemble. off : son axe (à 22 m de celui du boulevard) ;
// y : le dessus du tablier ; half : sa demi-largeur ; track : l'écart de chacune des deux voies à l'axe ; s0, s1 : ses
// bouts, en abscisse du boulevard (bien au-delà du sol peint) ; station : la gare « Carrefour », posée sur le pont de
// la rue du Métro.
export const RAIL = { off: 22, y: 6.4, half: 2.2, track: 1.0, s0: -70 - BU0, s1: 90 - BU0, station: { s0: -13 - BU0, s1: 13 - BU0 } };

// Les tronçons d'une rue : origine, longueur, direction (ux, uz), normale (nx, nz : à gauche quand on la parcourt),
// et distance depuis le début de la rue.
const cache = new Map();
export function segments(key) {
  if (cache.has(key)) return cache.get(key);
  const list = ROADS[key].pts, out = [];
  let s0 = 0;
  for (let i = 0; i < list.length - 1; i++) {
    const [ax, az] = list[i], [bx, bz] = list[i + 1], L = Math.hypot(bx - ax, bz - az);
    const ux = (bx - ax) / L, uz = (bz - az) / L;
    out.push({ ax, az, bx, bz, L, ux, uz, nx: uz, nz: -ux, s0 });
    s0 += L;
  }
  cache.set(key, out);
  return out;
}
export const roadLength = (key) => segments(key).reduce((n, s) => n + s.L, 0);
// Un point de la ville en coordonnées du boulevard : s le long, o vers le nord (positif à gauche).
export function alongB(x, z) {
  const g = segments('B')[0], [x0, z0] = ROADS.B.pts[0];
  return { s: (x - x0) * g.ux + (z - z0) * g.uz, o: (x - x0) * g.nx + (z - z0) * g.nz };
}
// L'abscisse, sur une rue, du point le plus proche de (u, v).
export function sOn(key, u, v) {
  const [x, z] = P(u, v);
  let best = Infinity, bs = 0;
  for (const g of segments(key)) {
    const k = Math.max(0, Math.min(g.L, (x - g.ax) * g.ux + (z - g.az) * g.uz));
    const d = Math.hypot(g.ax + g.ux * k - x, g.az + g.uz * k - z);
    if (d < best) { best = d; bs = g.s0 + k; }
  }
  return bs;
}

// Le point d'une rue à la distance s de son début, décalé de off (positif : à gauche de la rue).
export function at(key, s, off = 0) {
  const list = segments(key);
  const g = list.find((x) => s <= x.s0 + x.L) || list[list.length - 1];
  const k = s - g.s0;
  return { x: g.ax + g.ux * k + g.nx * off, z: g.az + g.uz * k + g.nz * off, ux: g.ux, uz: g.uz, nx: g.nx, nz: g.nz };
}
// Le point u du boulevard, décalé de v vers le nord (comme at('B', …)).
export const ub = (u, v = 0) => at('B', u - BU0, v);

// Ce qui passe sous le viaduc : les rues (la rue du Métro et la rue de l'Est sous un pont d'acier, la ruelle sous une
// arche) et le canal (sous le pont en treillis, qui enjambe aussi les deux quais) : leurs intervalles en abscisse du
// boulevard. Ailleurs, le viaduc est plein.
export const RAIL_GAPS = (() => {
  const lo = RAIL.off - RAIL.half - 0.3, hi = RAIL.off + RAIL.half + 0.3, out = [];
  for (const key of ['R', 'A', 'E']) {
    const r = ROADS[key], half = r.w / 2 + r.walk + 0.4;
    let s0 = Infinity, s1 = -Infinity;
    for (let s = 0; s <= roadLength(key); s += 0.1) for (const side of [-1, 0, 1]) {
      const p = at(key, s, side * half), b = alongB(p.x, p.z);
      if (b.o >= lo && b.o <= hi) { s0 = Math.min(s0, b.s); s1 = Math.max(s1, b.s); }
    }
    if (s0 < s1) out.push({ key, s0: s0 - 0.2, s1: s1 + 0.2 });
  }
  out.push({ key: 'canal', s0: CANAL.quays[0] - BU0, s1: CANAL.quays[1] - BU0 });
  return out.sort((a, b) => a.s0 - b.s0);
})();
// Les tronçons pleins du viaduc (rectangles tournés, comme les bâtiments) : pour la 3D, les obstacles et le sol.
export const RAIL_PIECES = (() => {
  const g = segments('B')[0], rot = Math.atan2(g.ux, g.uz), out = [];
  let s = RAIL.s0;
  for (const gp of [...RAIL_GAPS, { s0: RAIL.s1, s1: RAIL.s1 }]) {
    const p = at('B', (s + gp.s0) / 2, RAIL.off);
    if (gp.s0 - s > 0.5) out.push({ s0: s, s1: gp.s0, x: p.x, z: p.z, w: 2 * RAIL.half, d: gp.s0 - s, rot });
    s = gp.s1;
  }
  return out;
})();
// Une voie du viaduc (track : son écart à l'axe), d'un bout à l'autre.
export function railLine(track = 0) {
  const g = segments('B')[0], a = at('B', RAIL.s0, RAIL.off + track), b = at('B', RAIL.s1, RAIL.off + track);
  return { a: [a.x, a.z], b: [b.x, b.z], len: RAIL.s1 - RAIL.s0, ux: g.ux, uz: g.uz, rot: Math.atan2(g.ux, g.uz) };
}

// Un bâtiment de profondeur d le long d'une rue : side 1 (à gauche) ou -1 (à droite), sa façade (son +z local)
// tournée vers la rue ; gap : l'espace entre le trottoir et la façade. rot : rotation autour de y.
export function facing(key, s, side, d, gap = 0.3) {
  const r = ROADS[key];
  const p = at(key, s, side * (r.w / 2 + r.walk + gap + d / 2));
  const fx = -side * p.nx, fz = -side * p.nz;
  return { x: p.x, z: p.z, rot: Math.atan2(fx, fz) };
}
// Un bâtiment centré en (u, v), sa façade tournée vers (fu, fv) dans le repère du boulevard.
const S = [0, -1], E = [1, 0], N = [0, 1];
const place = (u, v, [fu, fv] = S) => { const [x, z] = P(u, v); return { x, z, rot: rotUV(fu, fv) }; };
// Au nord du boulevard, sa façade sur le trottoir (gap : l'espace entre les deux) ; au sud, sa façade au nord.
const north = (u, d, gap = 0.3) => place(u, B_EDGE + gap + d / 2, S);
const south = (u, d, gap = 0.3) => place(u, -(B_EDGE + gap + d / 2), N);

// Les coins d'un rectangle tourné (centre, taille w × d, rotation rot : son +z local devient (sin rot, cos rot)).
export function corners({ x, z, w, d, rot }) {
  const c = Math.cos(rot), s = Math.sin(rot);
  return [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]].map(([lx, lz]) => [x + lx * c + lz * s, z - lx * s + lz * c]);
}
// D'un repère local de bâtiment vers la ville.
export function toWorld({ x, z, rot }, lx, lz) {
  const c = Math.cos(rot), s = Math.sin(rot);
  return [x + lx * c + lz * s, z - lx * s + lz * c];
}

// Les quatre lieux (dans l'ordre des emplacements de la fiche), vitrine tournée vers la caméra. Chaque rive a le sien
// au nord du boulevard et le sien au sud, sa vitrine sur une rue : le netcafé et l'atelier (sa cour sur la rue du
// Métro) à l'ouest ; le marché de nuit (au bord du quai) et le bar à nouilles (sur la rue de l'Est) à l'est.
export const LIEUX = [
  { id: 'netcafe', w: 7.0, d: 5.0, h: 3.4, ...north(-8.6, 5.0) },
  { id: 'nouilles', w: 5.6, d: 4.8, h: 3.0, ...facing('E', sOn('E', 39, -9.5), -1, 4.8, 1.2) },
  { id: 'atelier', w: 7.6, d: 5.4, h: 3.8, ...facing('R', sOn('R', 0, -11.5), -1, 5.4, 2.4) },
  { id: 'marche', w: 7.6, d: 6.0, h: 4.2, ...north(31.3, 6.0) },
];

// La place des Quais : entre le boulevard, la rue du Métro, le viaduc (le hall de la gare) et le quai ouest, ouverte
// sur l'eau. Le square du Canal en face, au sud du boulevard.
const R_EAST = (v) => -v * (v > 0 ? 1.8 / 41.4 : 1.6 / 32) + ROADS.R.w / 2 + ROADS.R.walk; // le bord est des trottoirs de la rue du Métro
const VIADUCT_FRONT = RAIL.off - RAIL.half;
export const PLAZA = pts([R_EAST(B_EDGE), B_EDGE], [CANAL.quays[0], B_EDGE], [CANAL.quays[0], VIADUCT_FRONT], [R_EAST(VIADUCT_FRONT), VIADUCT_FRONT]);
export const SQUARE = pts([R_EAST(-B_EDGE), -B_EDGE], [CANAL.quays[0], -B_EDGE], [CANAL.quays[0], GROUND.v0], [R_EAST(GROUND.v0), GROUND.v0]);
// Ton banc, sur la place : tourné vers le boulevard et la caméra, un peu vers l'eau (rot : vers où l'on regarde).
export const BENCH = { ...place(7.6, 12.2), rot: 0.9 };
// Les services, autour de la place, leurs façades au sud comme celles des lieux : le Commissariat (le support, ses
// tickets et ses enquêteurs) au fond, contre le viaduc, à côté du hall de la gare ; à l'entrée de la place, de part et
// d'autre de l'ouverture sur le boulevard (par où l'on voit ton banc), la Bibliothèque côté rue du Métro (les
// archives ; sa façade est le Mur des livraisons, une plaque par tâche livrée) et le Bureau de contrôle côté quai (les
// inspecteurs qui relisent le travail, et leurs drones). On entre dans les trois.
export const SERVICES = {
  commissariat: { id: 'commissariat', w: 5.6, d: 3.8, h: 3.6, ...place(12.0, 17.6) },
  bibliotheque: { id: 'bibliotheque', w: 5.2, d: 3.4, h: 3.2, ...place(6.2, 7.1) },
  controle: { id: 'controle', w: 4.6, d: 4.2, h: 3.2, ...place(14.6, 7.5) },
};
// La bouche de métro (le passage vers le Quai 0), sur la place, devant le hall de la gare : son escalier descend vers
// le boulevard.
export const METRO = { w: 1.8, d: 3.6, ...place(5.4, 14.6) };

// Le square du Canal, en face de la place : un petit jardin public, ses pelouses entourées d'une grille basse. Une
// allée en diagonale, de l'entrée près du carrefour jusqu'à la passerelle, traverse la placette de la fontaine ; une
// allée courte y mène depuis le boulevard ; une promenade longe le quai. Des bancs autour de la fontaine, tournés vers
// elle, et le long de la promenade, tournés vers l'eau : les membres en pause viennent parfois s'y asseoir
// (pauses.js). Deux massifs de fleurs, des arbres, deux réverbères. Angles en degrés, dans le repère du boulevard.
export const rEast = R_EAST;
export const PARK = (() => {
  const gate = [5.4, -5.2], end = [CANAL.quays[0], CANAL.foot];
  const L = Math.hypot(end[0] - gate[0], end[1] - gate[1]), dir = [(end[0] - gate[0]) / L, (end[1] - gate[1]) / L];
  const fountain = { u: gate[0] + dir[0] * 6.6, v: gate[1] + dir[1] * 6.6, r: 1.2, rim: 1.38, plaza: 2.9 };
  const ring = (deg, r) => [fountain.u + r * Math.cos((deg * Math.PI) / 180), fountain.v + r * Math.sin((deg * Math.PI) / 180)];
  // Les entrées de la placette : l'allée diagonale (vers l'entrée et vers la passerelle) et celle du boulevard.
  const diag = (Math.atan2(dir[1], dir[0]) * 180) / Math.PI;
  const entries = { gate: diag + 180, pont: diag, nord: 90 };
  // Les bancs : cinq autour de la fontaine (entre les entrées, tournés vers elle), trois le long de la promenade.
  const prom = [14.6, CANAL.quays[0]];
  const benches = [
    ...[2, 48, 180, 228, 276].map((a) => { const [u, v] = ring(a, 2.4); return { u, v, facing: [-Math.cos((a * Math.PI) / 180), -Math.sin((a * Math.PI) / 180)], ring: a }; }),
    ...[-8.6, -19.0, -22.0].map((v) => ({ u: prom[0] + 0.35, v, facing: [1, 0] })),
  ];
  // Deux places par banc (de part et d'autre de son milieu), là où l'on s'assied, tourné comme le banc.
  const seats = benches.flatMap((b, i) => [-0.42, 0.42].map((k) => ({ bench: i, u: b.u - b.facing[0] * 0.02 - b.facing[1] * k, v: b.v - b.facing[1] * 0.02 + b.facing[0] * k, facing: b.facing })));
  return {
    gate, end, dir, pathW: 1.8, fountain, ring, entries, prom, benches, seats,
    // L'allée du boulevard, sur l'axe de la fontaine ; l'entrée près du carrefour, pavée.
    nord: { u: fountain.u, w: 1.6 },
    entrance: [[R_EAST(-B_EDGE), -B_EDGE], [7.2, -B_EDGE], [5.9, -6.6], [R_EAST(-6.6), -6.6]],
    beds: [{ u: 7.0, v: -15.6, r: 1.0 }, { u: 12.8, v: -16.2, r: 0.9 }],
    trees: [[6.6, -12.8, 'cerisier', 1.0], [13.2, -6.4, 'tilleul', 1.05], [8.0, -20.2, 'tilleul', 1.1], [12.4, -21.4, 'cerisier', 0.95], [5.6, -18.0, 'cerisier', 0.9]],
    lamps: [[7.4, -7.9], [13.3, -13.8]],
  };
})();

// Les terrains vagues derrière leurs palissades de chantier : la ville qui grandira. Un à l'ouest de l'atelier, un sur
// la rive est, au-delà de la rue de l'Est.
export const HOARDINGS = [
  { w: 4.4, d: 6, ...place(-14.0, -11.0, N) },
  { w: 6, d: 6, ...place(45.3, -11.0, N) },
];

// Les tours : le long des rues (façade sur la rue), chacune d'un type d'immeuble (bureaux, logements, brique,
// bandeaux, hôtel, mixte : peintures.js), de 3 à 8 étages, un commerce au rez-de-chaussée (shop : SHOPS de
// peintures.js). Quelques enseignes seulement, là où on en trouverait : sign (en bandeau au premier étage), vert
// (verticale, au coin), blade (en drapeau). setback : les étages du haut en retrait ; ad : le grand écran ; holo :
// l'hologramme publicitaire sur le toit ; id : celles que le décor retrouve (affiches, câbles, enseignes).
// rdc : côté caméra, on n'en voit que le rez-de-chaussée (l'immeuble entier cacherait la ville).
const T = (key, s, side, w, d, h, type, extra = {}) => ({ w, d, h, type, ...facing(key, s, side, d, extra.gap ?? 0.3), ...extra });
const Tp = (at2, w, d, h, type, extra = {}) => ({ w, d, h, type, ...at2, ...extra });
const vR = (v) => sOn('R', 0, v);
export const TOWERS = [
  // La rue du Métro au nord du viaduc, étroite, ses tours face à face (câbles, lanternes, enseignes en drapeau).
  T('R', vR(29.1), -1, 5.6, 5.5, 9, 'mixte', { shop: 5, vert: 'SUSHI', id: 'sushi' }),
  T('R', vR(35.9), -1, 6, 7, 24, 'bureaux', { setback: true, shop: 2 }),
  T('R', vR(32.7), 1, 6, 7, 21, 'bandeaux', { shop: 6, sign: 'CINÉMA', id: 'cinema' }),
  // Derrière le viaduc, leurs commerces tournés vers les arches.
  Tp(place(-26.1, 29.8), 6.5, 6, 15, 'logements', { shop: 1 }),
  Tp(place(-16.2, 30.0), 7, 6, 18, 'mixte', { shop: 4, vert: 'KARAOKÉ' }),
  Tp(place(13.2, 29.8), 7, 6, 9, 'brique', { shop: 7, sign: 'CAFÉ', holo: true }),
  Tp(place(31.0, 29.8), 7, 6, 18, 'bandeaux', { shop: 5 }),
  Tp(place(45.1, 30.0), 6.5, 6.5, 12, 'logements', { shop: 3 }),
  // Au nord du boulevard : de part et d'autre de la ruelle, et au-delà de la rue de l'Est (le grand écran).
  Tp(north(-17.1, 6), 5, 6, 21, 'hotel', { shop: 0, blade: 'HÔTEL', id: 'hotel' }),
  Tp(north(-25.35, 6), 6.5, 6, 12, 'brique', { shop: 3, vert: 'BAR' }),
  Tp(north(44.6, 6), 4.6, 6, 21, 'bureaux', { shop: 2, ad: true }),
  // Au sud du boulevard, à l'ouest : leurs façades sur le boulevard ; l'affiche sur le flanc qu'on longe.
  Tp(south(-20.6, 7), 7, 7, 15, 'bandeaux', { shop: 5, sign: 'CLINIQUE', id: 'flanc' }),
  Tp(south(-27.4, 7), 5, 7, 18, 'logements', { shop: 3 }),
  // Côté caméra (rez-de-chaussée seulement) : derrière l'atelier, derrière le bar à nouilles.
  T('R', vR(-20), -1, 6, 6, 12, 'brique', { rdc: true }),
  T('E', sOn('E', 39, -21), -1, 6, 4.8, 12, 'bureaux', { rdc: true }),
];
