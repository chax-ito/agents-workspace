// Fiche de l'univers « Quai 0 » : le monde caché, sous le Secteur 9 de Mégapole. Une station de métro désaffectée,
// rendue à ceux qui codent pour eux-mêmes. On y descend par la bouche de métro de la place, on en remonte par son
// escalier ; ses tâches et ses membres (le souterrain, dans le cœur) ne se montrent jamais à la surface.
// Une seule grande salle, comme un open space : le quai, sa voie et le quai d'en face, condamné. Quatre lieux y
// accueillent chacun une tâche : la rame restée à quai, devenue une planque ; le bar du quai ; la salle des machines,
// au pied du grand ventilateur ; l'ancien guichet, devenu une ferme de serveurs. Le chef a la cabine du chef de
// station, au pied de l'escalier.
// Sans 3D (vérifiée par univers.test.js) ; la 3D est dans station.js (la salle, la voie, la rame, l'escalier, ta cabine,
// le décor des lieux, la lumière) et lieux.js (les postes de chaque lieu, installés avec sa tâche).
// Rubis et ultraviolet sur un carrelage crème encrassé : jamais les couleurs d'état (bleu, or, vermillon, vert).

// Le plan de la station. Repère : x vers l'est, z vers le sud ; la caméra regarde depuis le sud-est.
// La salle va de x0 à x1 ; le mur du fond (nord) en zn, derrière le quai d'en face ; le bord du quai en edge ; le mur
// sud en zs ; h : la hauteur des murs.
export const HALL = { x0: -15.5, x1: 14.5, zn: -10.2, edge: -4.2, zs: 5.0, h: 4.6 };
// La voie, en contrebas : la fosse va du quai d'en face (far) au bord du quai ; floor : son fond ; axis : l'axe des rails.
export const TRACK = { far: -7.6, floor: -1.25, axis: -5.7 };
// La rame à l'arrêt, plancher au niveau du quai, portes ouvertes côté quai (doors : leur milieu, depuis le centre).
export const CAR = { x: -8.0, z: -5.7, len: 10.8, w: 2.7, h: 2.9, doors: [-3.1, 0, 3.1] };
// L'escalier qui remonte vers la place du Secteur 9 : du pied (x0) au haut (x1), entre z0 et z1, haut de top mètres.
export const STAIRS = { x0: 9.4, x1: 14.5, z0: -3.9, z1: -1.6, top: 3.4 };
// Ta cabine (celle du chef de station) : vitrée, au sud-est du quai, tournée vers les lieux.
export const BOOTH = { x: 11.8, z: 2.6, w: 3.4, d: 3.0 };
// L'allée du quai, entre son bord et les lieux : là où passent les recrues.
export const AISLE = -2.7;
// Les quatre lieux, dans l'ordre des emplacements : la rame, le bar, la salle des machines, le guichet.
export const CELLS = [[-8.0, -5.7], [-2.8, 1.3], [-11.0, 1.3], [4.4, 1.3]];

const { x0, x1, zn, zs, h } = HALL;
const row = (xs, z, rot) => xs.map((x) => ({ x, z, rot }));
const R = Math.PI / 2;

// Chaque lieu dispose ses six postes à sa façon ({ x, z, rot } autour de son centre ; la personne s'assied à 0,72 m
// devant le plan de travail, dans son repère : rot = 0, elle regarde vers le nord).
export const PLACES = [
  // La rame : six cabines contre les fenêtres côté tunnel, dos au quai.
  { id: 'rame', name: 'La rame', slots: row([-3.875, -2.325, -0.775, 0.775, 2.325, 3.875], -0.92, 0) },
  // Le bar du quai : six tabourets au comptoir, face au mur des bouteilles.
  { id: 'bar', name: 'Le bar du quai', slots: row([-2.5, -1.5, -0.5, 0.5, 1.5, 2.5], -0.6, 0) },
  // La salle des machines : deux rangées d'établis tournés vers le ventilateur.
  { id: 'machines', name: 'La salle des machines', slots: [...[-1.25, 0, 1.25].map((z) => ({ x: -1.3, z, rot: R })), ...[-1.25, 0, 1.25].map((z) => ({ x: 1.3, z, rot: R }))] },
  // Le guichet : trois guichets de chaque côté de la cabine, un écran dans chaque vitre.
  { id: 'guichet', name: 'Le guichet', slots: [...row([-1.5, 0, 1.5], -0.85, Math.PI), ...row([-1.5, 0, 1.5], 0.85, 0)] },
];

export default {
  id: 'quai-zero',
  name: 'Quai 0',
  // Le monde du cœur que montre cet univers : le souterrain (voir choix.js, CACHES).
  monde: 'souterrain',
  words: {
    brand: 'Quai 0',
    place: { of: 'du quai', in: 'sur le quai' },
    zone: { a: 'un lieu', the: 'le lieu', each: 'chaque lieu' },
  },
  // La vue d'ensemble : tout le quai, la voie, le quai d'en face et le haut du mur du fond.
  frame: [[x0, 0, zn], [x1, 0, zn], [x1, 0, zs], [x0, 0, zs], [x0, h, zn], [x1, h, zn], [x0, h, zs]],
  cells: CELLS,
  zoneSize: { w: 6.2, d: 4.0 },
  // Le contrat compte les postes d'une tâche : chaque lieu en a autant (voir PLACES, vérifié par univers.test.js).
  slots: PLACES[0].slots,
  places: PLACES,
  // Tenues : vestes claires et franches, lisibles sur le carrelage sombre (jamais les couleurs d'état). led : la couleur
  // des détails lumineux (liseré de la veste, visière, casque, masque) ; trim : le col ou la capuche.
  looks: [
    { shirt: '#FF3D7F', pants: '#16141C', hair: '#111111', skin: '#F1D0B5', hairStyle: 'short', trim: '#B0164F', led: '#F4F0FF' },
    { shirt: '#EDE6DA', pants: '#1E1C26', hair: '#FF8FB1', skin: '#C68A62', hairStyle: 'long', trim: '#A79E90', led: '#FF3D7F' },
    { shirt: '#9D7BFF', pants: '#16141C', hair: '#E8E8F0', skin: '#8D5A3B', hairStyle: 'bun', trim: '#5B3FC4', led: '#FFD1E0' },
    { shirt: '#C9C5D6', pants: '#26222E', hair: '#2B1D14', skin: '#F5DCC4', hairStyle: 'short', trim: '#8C889A', led: '#9D7BFF' },
    { shirt: '#FF8FB1', pants: '#1E1C26', hair: '#111111', skin: '#E0B48F', hairStyle: 'long', trim: '#C2577B', led: '#F4F0FF' },
    { shirt: '#3A3346', pants: '#121016', hair: '#FF3D7F', skin: '#5C3A26', hairStyle: 'short', trim: '#221E2A', led: '#FF3D7F' },
    { shirt: '#D9C8FF', pants: '#26222E', hair: '#5A3A22', skin: '#F2D3B5', hairStyle: 'bun', trim: '#9886C4', led: '#FF3D7F' },
    { shirt: '#B8164F', pants: '#121016', hair: '#D8D8E4', skin: '#C68A62', hairStyle: 'long', trim: '#7A0E34', led: '#FFD1E0' },
    { shirt: '#F4F0FF', pants: '#26222E', hair: '#9D7BFF', skin: '#8D5A3B', hairStyle: 'short', trim: '#B9B5CC', led: '#9D7BFF' },
    { shirt: '#6E4BD8', pants: '#121016', hair: '#F2D3B5', skin: '#F5DCC4', hairStyle: 'bun', trim: '#45309A', led: '#FF8FB1' },
  ],
  // Le chef, dans sa cabine : long manteau noir, lunettes miroir, cheveux argent, liseré rubis.
  bossLook: { shirt: '#14121A', pants: '#0E0D12', hair: '#D8D8E4', skin: '#E9C3A0', hairStyle: 'short', trim: '#0E0D12', led: '#FF3D7F' },
  // Le référent de chaque lieu en porte le responsable (people.js) : le chef de train (képi, cravate rubis, palette de
  // départ), le barman (gilet, nœud papillon, torchon), le chef mécanicien (casque, bleu à bandes, clé), le chef de gare
  // (képi rouge, manteau, palette).
  leads: {
    rame: { shirt: '#26222E', pants: '#121016', hat: 'kepi', hatColor: '#26222E', hatBand: '#FF3D7F', tie: '#FF3D7F', prop: 'palette', propColor: '#FF3D7F' },
    bar: { shirt: '#EDE6DA', pants: '#121016', vest: '#3A2034', bowtie: '#FF3D7F', prop: 'torchon', propColor: '#EDE6DA' },
    machines: { shirt: '#3A3346', pants: '#3A3346', hat: 'casque', hatColor: '#9D7BFF', vest: '#4A3F5C', stripes: true, prop: 'cle' },
    guichet: { shirt: '#14121A', pants: '#0E0D12', coat: '#26222E', hat: 'kepi', hatColor: '#B8164F', hatBand: '#EDE6DA', tie: '#B8164F', prop: 'palette', propColor: '#FF3D7F' },
  },
  // Le contrôleur qui vient relire le travail d'une tâche : képi violet, long manteau, sa planchette de contrôle.
  inspector: { shirt: '#1E1A26', pants: '#0E0D12', hair: '#D8D8E4', skin: '#E0B48F', hairStyle: 'short', coat: '#2A2440', hat: 'kepi', hatColor: '#2A2440', hatBand: '#9D7BFF', prop: 'planchette', led: '#9D7BFF' },
};
