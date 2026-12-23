// Fiche de l'univers « Mégapole » : une ville cyberpunk sombre. Un quartier après l'averse, coupé en deux rives par un
// canal : un boulevard en diagonale qui le passe sur un pont, une place ouverte sur l'eau où le chef a son banc, entourée
// de ses services, et quatre lieux qui accueillent chacun une tâche (le netcafé, le bar à nouilles, l'atelier, le
// marché de nuit). Un train aérien passe derrière eux, sur un viaduc de briques, s'arrête à la gare du carrefour et
// franchit le canal sur un pont en treillis.
// Sans 3D (vérifiée par univers.test.js) ; le plan est dans plan.js ; la 3D dans ville.js (rues, tours, banc du chef,
// métro, train), canal.js (l'eau, les quais, les ponts, la péniche), lieux.js (les quatre bâtiments vus de dehors),
// interieurs.js (leurs pièces et leurs postes), postes.js (écrans, tenues), effets.js (lueurs, hologrammes) et decor.js
// (lumières, jour et nuit, animations). La
// pause dehors : pauses.js (les places devant les lieux, le mur à taguer et les trajets), mur.js (la peinture du mur)
// et graffs.js (les dessins).
// Néons violets, roses et lilas : jamais les couleurs d'état (bleu, or, vermillon, vert).

import { LIEUX, SERVICES, corners } from './plan.js';

// Le plan de la ville (rues, place, bâtiments) est dans plan.js. Chaque emplacement de tâche est un des quatre lieux.
const r2 = (v) => Math.round(v * 100) / 100;
// La vue d'ensemble : les quatre lieux en entier, avec la place de leurs enseignes au-dessus des toits.
// Et la place des services (Commissariat, Bibliothèque, Bureau de contrôle), au premier plan.
const frame = [...LIEUX, ...Object.values(SERVICES)].flatMap((l) => corners(l).flatMap(([x, z]) => [[r2(x), 0, r2(z)], [r2(x), l.h + 2.2, r2(z)]]));

// Chaque lieu dispose ses six postes à sa façon ({ x, z, rot } autour de son centre ; la personne s'assied à 0,72 m
// devant le plan de travail, dans son repère).
const row = (xs, z, rot) => xs.map((x) => ({ x, z, rot }));
export const PLACES = [
  // Le netcafé : deux rangées de trois cabines adossées à une cloison.
  { id: 'netcafe', name: 'Le netcafé', slots: [...row([-1.6, 0, 1.6], 0.34, 0), ...row([-1.6, 0, 1.6], -0.34, Math.PI)] },
  // Le bar à nouilles : six tabourets au comptoir, face à la cuisine.
  { id: 'nouilles', name: 'Le bar à nouilles', slots: row([-2.25, -1.35, -0.45, 0.45, 1.35, 2.25], -0.55, 0) },
  // L'atelier : deux rangées d'établis tournés vers le mur du fond, la voiture sur son pont à côté.
  { id: 'atelier', name: 'L’atelier', slots: [...[-1.25, 0, 1.25].map((z) => ({ x: -2.6, z, rot: Math.PI / 2 })), ...[-1.25, 0, 1.25].map((z) => ({ x: -0.15, z, rot: Math.PI / 2 }))] },
  // Le marché de nuit : deux rangées de trois étals, de part et d'autre d'une allée.
  { id: 'marche', name: 'Le marché de nuit', slots: [...row([-2.0, 0, 2.0], -0.72, Math.PI), ...row([-2.0, 0, 2.0], 0.72, 0)] },
];

export default {
  id: 'megapole',
  name: 'Mégapole',
  // L'heure du monde tant que le chef n'en a pas choisi une (heure.js) : minuit, la ville sous ses néons.
  defaultHour: 0,
  words: {
    brand: 'Secteur 9',
    place: { of: 'du secteur', in: 'dans le secteur' },
    zone: { a: 'un lieu', the: 'le lieu', each: 'chaque lieu' },
    // Les services de la place (le support, la relecture, les archives) et les habitants de leurs salles : leurs noms
    // dans l'interface (enseignes, panneaux, fiches). Le Quai 0 reprend ceux-ci.
    services: {
      commissariat: { name: 'Commissariat', the: 'le Commissariat', of: 'du Commissariat', hint: 'Le support : ouvrir la console des tickets (un clic sur le bâtiment y fait entrer)' },
      controle: { name: 'Bureau de contrôle', the: 'le Bureau de contrôle', of: 'du Bureau de contrôle', hint: 'Les relectures du Bureau de contrôle (un clic sur le bâtiment y fait entrer)' },
      bibliotheque: { name: 'Bibliothèque', the: 'la Bibliothèque', of: 'de la Bibliothèque', wall: 'au mur', hint: 'Les archives des tâches closes (un clic sur le bâtiment y fait entrer, sur une plaque ouvre son archive)' },
    },
    npcs: {
      accueil: { name: 'Accueil', hint: 'L’agent d’accueil : la console des tickets' },
      chefInspecteur: { name: 'Chef inspecteur', hint: 'Le registre de toutes les relectures, et ce que chaque projet exige avant de livrer' },
      archiviste: { name: 'Archiviste', hint: 'Les archives des tâches closes : chercher, relire, rouvrir' },
      lecteur: { name: 'Un lecteur', hint: 'Plongé dans les archives · clic : le catalogue' },
    },
  },
  frame,
  cells: LIEUX.map((l) => [r2(l.x), r2(l.z)]),
  zoneSize: { w: 6.2, d: 4.4 },
  // Le contrat compte les postes d'une tâche : chaque lieu en a autant (voir PLACES, vérifié par univers.test.js).
  slots: PLACES[0].slots,
  places: PLACES,
  // Tenues : des vestes claires et franches, lisibles de nuit sur le bitume sombre (jamais les couleurs d'état). led : la
  // couleur des détails lumineux (liseré de la veste, visière, casque, masque) ; trim : le col ou la capuche.
  looks: [
    { shirt: '#E879F9', pants: '#1F1D2B', hair: '#111111', skin: '#F1D0B5', hairStyle: 'short', trim: '#A21CAF', led: '#F4F0FF' },
    { shirt: '#8B5CF6', pants: '#1F1D2B', hair: '#F6B3D1', skin: '#C68A62', hairStyle: 'long', trim: '#5B21B6', led: '#F9A8D4' },
    { shirt: '#F1F0F7', pants: '#2B2840', hair: '#C8A2FF', skin: '#F5DCC4', hairStyle: 'bun', trim: '#B9B5CC', led: '#E879F9' },
    { shirt: '#DB2777', pants: '#1F1D2B', hair: '#E8E8F0', skin: '#8D5A3B', hairStyle: 'short', trim: '#9D174D', led: '#F4F0FF' },
    { shirt: '#C4B5FD', pants: '#2B2840', hair: '#2B1D14', skin: '#E0B48F', hairStyle: 'long', trim: '#7C6BC4', led: '#E879F9' },
    { shirt: '#3B3456', pants: '#15141C', hair: '#F9A8D4', skin: '#5C3A26', hairStyle: 'short', trim: '#26213A', led: '#F9A8D4' },
    { shirt: '#F9A8D4', pants: '#2B2840', hair: '#111111', skin: '#8D5A3B', hairStyle: 'bun', trim: '#BE5A92', led: '#C4B5FD' },
    { shirt: '#A855F7', pants: '#1F1D2B', hair: '#F2D3B5', skin: '#F2D3B5', hairStyle: 'long', trim: '#6B21A8', led: '#F4F0FF' },
    { shirt: '#CBD0DE', pants: '#2B2840', hair: '#C8A2FF', skin: '#C68A62', hairStyle: 'short', trim: '#8C91A3', led: '#E879F9' },
    { shirt: '#BE185D', pants: '#15141C', hair: '#5A3A22', skin: '#F5DCC4', hairStyle: 'bun', trim: '#831843', led: '#F9A8D4' },
  ],
  // Le chef, sur son banc de la place : long manteau noir, lunettes miroir, cheveux argent, liseré rose.
  bossLook: { shirt: '#1B1926', pants: '#15141C', hair: '#D8D8E4', skin: '#E9C3A0', hairStyle: 'short', trim: '#15131F', led: '#F9A8D4' },
  // Le référent de chaque lieu en porte le responsable (people.js) : le gérant du netcafé (long manteau, micro-casque),
  // le cuisinier du bar à nouilles (toque, tablier, louche), le chef d'atelier (casque, gilet à bandes, clé), le placier
  // du marché (casquette, gilet à poches, planchette). Jamais les couleurs d'état.
  leads: {
    netcafe: { shirt: '#2B2840', pants: '#15131F', coat: '#4C3E70', hat: 'micro', hatColor: '#E879F9', prop: 'planchette' },
    nouilles: { shirt: '#F4F0FF', pants: '#2A2030', hat: 'toque', apron: '#F9A8D4', prop: 'louche' },
    atelier: { shirt: '#3B3654', pants: '#2E2A40', hat: 'casque', hatColor: '#F4F0FF', vest: '#C084FC', stripes: true, prop: 'cle' },
    marche: { shirt: '#5B4A3A', pants: '#2A2030', hat: 'casquette', hatColor: '#E879F9', vest: '#3A2F2A', prop: 'planchette' },
  },
  // Les services de la place (services.js, salles.js) : l'inspecteur du Bureau de contrôle (long manteau, casquette
  // lilas, planchette) et son chef (képi à bandeau rose, manteau prune), l'agent d'accueil du Commissariat
  // (micro-casque, gilet), l'archiviste de la Bibliothèque (chignon argent, gilet, nœud papillon lilas, un stylet
  // lumineux), un lecteur (capuche relevée) et, par-dessus leur tenue, le pardessus des enquêteurs.
  inspector: { shirt: '#2B2840', pants: '#15131F', hair: '#C8A2FF', skin: '#C68A62', hairStyle: 'short', coat: '#3B2F5C', hat: 'casquette', hatColor: '#C4B5FD', prop: 'planchette', led: '#E879F9' },
  chefInspecteur: { shirt: '#2B2840', pants: '#15131F', hair: '#E8E8F0', skin: '#8D5A3B', hairStyle: 'short', coat: '#4C2F5C', hat: 'kepi', hatColor: '#2B2840', hatBand: '#F9A8D4', prop: 'planchette', led: '#F9A8D4' },
  accueil: { shirt: '#3B3456', pants: '#15131F', hair: '#111111', skin: '#F1D0B5', hairStyle: 'bun', vest: '#5B4A7A', hat: 'micro', hatColor: '#E879F9', prop: 'feutre', propColor: '#F9A8D4', led: '#F9A8D4' },
  archiviste: { shirt: '#F1F0F7', pants: '#2B2840', hair: '#D8D8E4', skin: '#F5DCC4', hairStyle: 'bun', vest: '#4C3E70', bowtie: '#C4B5FD', prop: 'feutre', propColor: '#C4B5FD', led: '#C4B5FD' },
  lecteur: { shirt: '#3B3456', pants: '#15131F', hair: '#F9A8D4', skin: '#5C3A26', hairStyle: 'short', trim: '#26213A', led: '#C4B5FD', role: 'junior' },
  enqueteur: { coat: '#2B2840' },
};
