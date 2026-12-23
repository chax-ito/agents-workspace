// Le plan des Alizés, sans 3D (lu par la fiche, le sol peint, l'île et ses bâtiments) : « L'Anse », la maquette B
// choisie le 17 décembre 2026. Une baie ouverte vers la caméra (au sud-est), gardée par deux caps : à l'ouest, la
// falaise et sa grotte (le passage vers le Quai 0) ; à l'est, la pointe rocheuse et son phare. Au fond de la baie, la
// paillote et l'école de surf ; sur la rive ouest, la cabane de pêcheurs ; sur l'eau, au pied du cap est, les
// bungalows sur pilotis. Ton transat est au bout du ponton, au milieu de la baie. Derrière, la jungle, ses collines et
// le volcan endormi.
// Repère : x vers l'est, z vers le sud (la caméra regarde depuis le sud-est). Rien de ce qu'on doit voir ne tourne le
// dos à la caméra : les façades regardent le sud ou l'est.

// Le rivage : une polyligne [x, z, largeur de la plage], la terre à gauche quand on la parcourt (du sud de la falaise
// au large de la pointe est, en faisant le tour de la baie). La largeur du sable dit où commence l'herbe.
export const SHORE = [
  [-44, 52, 2], [-36, 40, 2], [-31, 30, 2], [-27, 20, 3], [-23.5, 11, 6], [-21.8, 3, 8], [-20.8, -4, 8], [-18, -9, 9],
  [-12, -11.5, 9], [-3, -12, 9], [6, -12, 9], [14, -11, 8], [19.5, -7.5, 5], [22.3, -1.5, 4], [23.6, 5, 3], [25.4, 12, 3],
  [28, 18, 2], [31.5, 21.5, 2], [35.5, 21, 2], [39, 16, 3], [45, 11.5, 5], [54, 8.5, 6], [70, 6, 6], [96, 4, 6],
];
// La côte nord, qui ferme l'île (de l'est à l'ouest) : au-delà, la mer à nouveau.
export const NORTH = [[98, -24], [72, -48], [40, -64], [0, -76], [-50, -76], [-98, -40], [-98, 54]];
// Le récif, en travers de l'entrée de la baie : dedans, le lagon ; dehors, le large.
export const REEF = [[-31, 31], [-20, 32.5], [-8, 33], [4, 32.5], [16, 31], [26, 28], [32.5, 24.5]];
// Le sol peint s'étend jusque-là (au-delà, la mer).
export const GROUND = { x0: -100, x1: 100, z0: -80, z1: 60 };

// Le relief : le volcan endormi, au loin, et les collines de la jungle derrière la baie ([x, z du faîte, hauteur, z du
// pied]).
export const VOLCANO = { x: -2, z: -44, r: 13, h: 13 };
export const HILLS = [[-50, -28, 8, -19], [-36, -31, 11, -22], [-22, -34, 13, -24], [-8, -34, 11, -24.5], [6, -36, 13, -25], [20, -33, 10, -22], [32, -33, 8, -22], [46, -38, 5, -28], [60, -44, 3, -34]];
// La falaise du cap ouest : son emprise (sens des aiguilles d'une montre vue d'en haut, nord en haut), sa hauteur, et
// la grotte dans sa face est (le côté edge de l'emprise, à t de son début).
export const CLIFF = { foot: [[-50, 12], [-34, 15], [-29, 23], [-30, 31], [-36, 38], [-46, 39], [-54, 30]], h: 7, grotte: { edge: 2, t: 0.45, w: 3.2, h: 3.2 } };
// Les rochers : au pied de la falaise (la pêche), et la pointe du phare ([x, z, rayon]).
export const ROCKS = [[-26.6, 18.5, 1.4], [-25.4, 21.4, 1.5], [-24.3, 24.2, 1.2], [33.6, 21.4, 2.0], [36.8, 23, 1.8], [38.8, 20, 1.6]];

// Les quatre lieux, dans l'ordre des emplacements des tâches. w, d : leur emprise ; h : leur hauteur, toit compris
// (l'enseigne flotte au-dessus) ; rot : où regarde leur façade (0 : le sud, π / 2 : l'est).
export const LIEUX = [
  { id: 'paillote', x: -4, z: -18.2, rot: 0, w: 7.4, d: 5.2, h: 4.5 },
  { id: 'surf', x: 9.5, z: -18, rot: 0, w: 6.6, d: 4.6, h: 4.3 },
  { id: 'peche', x: -27.8, z: -0.5, rot: Math.PI / 2, w: 6.2, d: 4.4, h: 3.7 },
  // Les bungalows : trois cases sur pilotis, au bout d'un ponton parti de la rive est (de from à to).
  { id: 'bungalows', x: 17.4, z: 6.8, rot: 0, w: 11.2, d: 4.4, h: 4.9, huts: [[13.6, 7.2], [17.4, 6.8], [21.2, 6.4]], ponton: [[22.6, 3.6], [12.4, 4.6]] },
];

// Les services (les mêmes que la place de Mégapole, sous d'autres noms : fiche.js) : le poste de secours (le support),
// sur pilotis au fond de la plage ; le phare (la relecture), sur la pointe est, et la maison du gardien, où l'on entre ;
// l'office du tourisme (les archives), de l'autre côté du cap, face au large, près de l'embarcadère.
export const SERVICES = {
  commissariat: { id: 'commissariat', x: -14.4, z: -15.2, rot: 0, w: 4.4, d: 4.2, h: 5.2 },
  controle: { id: 'controle', x: 39.4, z: 14.4, rot: Math.PI / 4, w: 4.2, d: 3.4, h: 3.8, tower: { x: 36.4, z: 20.6, y0: 1.4, H: 7.5 } },
  bibliotheque: { id: 'bibliotheque', x: 45.4, z: 5.6, rot: Math.PI / 4, w: 6.0, d: 6.2, h: 4.7 },
};

// Ton transat, au bout du ponton qui part du fond de la baie, tourné vers les lieux (le nord).
export const PONTON_CHEF = [[2, -12.2], [2, 6.4]];
export const BOSS = { x: 2, z: 7.2, rot: Math.PI };
// L'embarcadère de la navette, sur la face est du cap, et la navette à quai.
export const EMBARCADERE = [[49.4, 11.4], [55.4, 18.8]];
export const NAVETTE = { x: 57.2, z: 16, rot: Math.PI / 4 + 0.35 };

// Les pauses (pauses.js) : le château de sable, au fond de la plage entre le poste de secours et la paillote ; le
// terrain de volley, sur la plage ouest (son centre, l'angle de sa longueur : son repère local, comme un bâtiment, x le
// long du terrain ; sa longueur, sa largeur) ; les deux hamacs, chacun entre deux cocotiers, en travers de la vue (le
// long de la vue, un hamac et celui qui y est allongé se liraient debout) ; les rochers de pêche (ROCKS) ;
// la baignade, dans le lagon devant le château ; les transats, entre la paillote et l'école de surf (leurs parasols
// entre eux) ; les serviettes, au bord du terrain de volley, le long de lui ([x, z du bassin, regard : où vont les
// pieds]). (En travers de la vue : le long de la vue, une serviette se lirait comme un panneau dressé.)
export const PAUSES = {
  chateau: [-10, -14.6],
  volley: { x: -21.64, z: -9.18, rot: Math.atan2(0.8, 0.6), L: 5.6, W: 2.8 },
  hamacs: [[[-31, 4.8], [-33.6, 8.2]], [[-28, 8.4], [-30.6, 12.2]]],
  rochers: [0, 1],
  baignade: [[-11, -8.6], [-8.4, -9.0], [-6.0, -8.4]],
  transats: { xs: [0.9, 2.15, 3.4, 4.65], z: -15.9 },
  serviettes: [[-24.74, -9.38, 2.5], [-22.94, -11.78, 2.5]],
};

// La nuit (nuit.js) : le feu de camp, en haut de la plage est (là, aucune couronne de cocotier ne le cache à la
// caméra) ; les torches de bambou (au pied de ton ponton, autour du feu, sur l'embarcadère) : [x, z, hauteur du sol].
// Elles s'allument au crépuscule.
export const NUIT = {
  feu: [21.7, -11.7],
  torches: [[1.0, -12.6], [3.0, -12.6], [20.6, -12.6], [22.9, -12.7], [54.55, 18.87, 0.7], [52.15, 15.91, 0.7]],
};
// La faune (faune.js) : les mouettes, qui tournent au-dessus de la baie ([centre x, z, rayon, hauteur]) ; les crabes,
// sur le sable mouillé ([x, z] : ils courent le long du rivage) ; la tortue, qui fait sa ronde dans le lagon ([centre x, z,
// rayons]) ; les dauphins, qui bondissent au large du récif (d'où, dans quelle direction).
export const FAUNE = {
  mouettes: [[-2, 2, 20, 10], [6, -2, 14, 12], [-10, 8, 25, 9]],
  crabes: [[-6.5, -12.45], [20.65, -6.2], [-22.2, 1.0], [-25.8, 15.6]],
  tortue: { x: 8, z: 16, rx: 5.5, rz: 3.2 },
  dauphins: { x: 6, z: 39.5, dir: [0.96, -0.29] },
};

// Les cocotiers : [x, z, hauteur, penché vers (dx, dz)].
export const PALMS = [
  [-31, 4.8, 8], [-28, 8.4, 7.5], [-30.6, 12.2, 8], [-30, -8, 8], [-24, -14, 7.5, [1.2, 1]], [-20, -21.6, 8], [-12.4, -22, 7],
  [2.4, -22.4, 8.5], [5.2, -21.4, 7], [16, -21.6, 8], [20, -17, 7.5], [24.5, -9, 7, [-1.4, 0.6]], [27.6, 2, 7.5], [29.5, 9, 8],
  [38, 2, 8], [44, 2, 7.5], [-22.6, 13.2, 6.5, [1.4, 0.8]], [17.4, -10.6, 7, [0.3, 1.6]], [-33.6, 8.2, 7.5, [-0.6, 0.5]],
];

// Les buissons d'hibiscus, au pied des lieux et des services : [x, z, taille].
export const BUSHES = [[-9.2, -20.6], [1.6, -20.8], [5.4, -20.6, 0.9], [14.6, -20.2], [-17.6, -17.6, 0.9], [-25.4, -5.8], [-25.2, 4.2, 0.8], [48.6, 3.0], [43.2, 12.6, 0.8], [35.4, 12.2, 0.9]];

// Les coins de l'emprise d'un bâtiment, dans la scène.
export function corners({ x, z, w, d, rot = 0 }) {
  const c = Math.cos(rot), s = Math.sin(rot);
  return [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]].map(([lx, lz]) => [x + lx * c + lz * s, z - lx * s + lz * c]);
}
// D'un repère local de bâtiment (lx le long de la façade, lz vers l'avant) vers la scène.
export function toWorld({ x, z, rot = 0 }, lx, lz) {
  const c = Math.cos(rot), s = Math.sin(rot);
  return [x + lx * c + lz * s, z - lx * s + lz * c];
}

// Un décalage de la polyligne du rivage : vers le large (k > 0), ou vers l'intérieur (k < 0 ; withWidth : de la largeur
// de plage propre à chaque point).
export function offsetShore(line, k, withWidth = false) {
  return line.map((p, i) => {
    const a = line[Math.max(0, i - 1)], b = line[Math.min(line.length - 1, i + 1)];
    let dx = b[0] - a[0], dz = b[1] - a[1];
    const n = Math.hypot(dx, dz) || 1;
    dx /= n; dz /= n;
    const kk = withWidth && p[2] != null ? -p[2] : k;
    return [p[0] - dz * kk, p[1] + dx * kk];
  });
}

// Sur la terre ferme (dans le contour de l'île : le rivage, puis la côte nord) ?
const LAND = [...SHORE, ...NORTH];
export function onLand(x, z) {
  let inside = false;
  for (let i = 0, j = LAND.length - 1; i < LAND.length; j = i++) {
    const [xi, zi] = LAND[i], [xj, zj] = LAND[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
// La distance au rivage (à la polyligne SHORE).
export function shoreDistance(x, z) {
  let best = Infinity;
  for (let i = 0; i < SHORE.length - 1; i++) {
    const [ax, az] = SHORE[i], [bx, bz] = SHORE[i + 1], dx = bx - ax, dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    best = Math.min(best, Math.hypot(x - ax - t * dx, z - az - t * dz));
  }
  return best;
}
