// Fiche de l'univers « Les Alizés » : une île paradisiaque, le même monde que Mégapole (les mêmes tâches, les mêmes
// membres) sous un autre habillage. Une baie ouverte vers toi (plan.js) : la paillote, l'école de surf, la cabane de
// pêcheurs et les bungalows sur pilotis accueillent chacun une tâche ; le poste de secours (le support), le phare (la
// relecture) et l'office du tourisme (les archives) sont ses services ; ton transat est au bout du ponton.
// Sans 3D (vérifiée par univers.test.js) ; le plan est dans plan.js, la 3D dans decor.js (l'île, la lumière selon
// l'heure) et interieurs.js (les pièces et leurs postes).
// Un décor nuancé (lagon gris-bleu, sable crème, verts olive, couchant rose) : jamais les couleurs d'état (bleu, or,
// vermillon, vert), dont il garde au moins 20 d'écart (CIEDE2000).

import { LIEUX, SERVICES, BOSS, corners } from './plan.js';

const r2 = (v) => Math.round(v * 100) / 100;
// La vue d'ensemble : les quatre lieux et les trois services en entier, avec la place de leurs enseignes au-dessus des
// toits, et ton transat.
const frame = [
  ...[...LIEUX, ...Object.values(SERVICES)].flatMap((l) => corners(l).flatMap(([x, z]) => [[r2(x), 0, r2(z)], [r2(x), l.h + 2.2, r2(z)]])),
  [BOSS.x, 0, BOSS.z], [BOSS.x, 2.4, BOSS.z],
];

// Chaque lieu dispose ses six postes à sa façon ({ x, z, rot } autour de son centre ; la personne s'assied à 0,72 m
// devant le plan de travail, dans son repère).
const row = (xs, z, rot) => xs.map((x) => ({ x, z, rot }));
export const PLACES = [
  // La paillote : six tabourets au comptoir de bambou.
  { id: 'paillote', name: 'La paillote', slots: row([-2.25, -1.35, -0.45, 0.45, 1.35, 2.25], -0.55, 0) },
  // L'école de surf : deux rangées de trois établis où l'on façonne les planches.
  { id: 'surf', name: 'L’école de surf', slots: [...row([-1.8, 0, 1.8], 0.45, 0), ...row([-1.8, 0, 1.8], -1.15, 0)] },
  // La cabane de pêcheurs : six postes le long des filets qui sèchent.
  { id: 'peche', name: 'La cabane de pêcheurs', slots: row([-2.5, -1.5, -0.5, 0.5, 1.5, 2.5], 0.3, 0) },
  // Les bungalows : deux terrasses par case, trois cases.
  { id: 'bungalows', name: 'Les bungalows', slots: row([-4.4, -2.9, -0.75, 0.75, 2.9, 4.4], 0.6, 0) },
];

export default {
  id: 'alizes',
  name: 'Les Alizés',
  words: {
    brand: 'Les Alizés',
    place: { of: 'de l’île', in: 'sur l’île' },
    zone: { a: 'un lieu', the: 'le lieu', each: 'chaque lieu' },
    services: {
      commissariat: { name: 'Poste de secours', the: 'le poste de secours', of: 'du poste de secours', hint: 'Le support : ouvrir la console des tickets (un clic sur le poste y fait entrer)' },
      controle: { name: 'Phare', the: 'le phare', of: 'du phare', hint: 'Les relectures : le registre du gardien du phare (un clic sur sa maison y fait entrer)' },
      bibliotheque: { name: 'Office du tourisme', the: 'l’office du tourisme', of: 'de l’office du tourisme', wall: 'au présentoir', hint: 'Les archives des tâches closes (un clic sur l’office y fait entrer, sur une carte postale ouvre son archive)' },
    },
    npcs: {
      accueil: { name: 'Chef sauveteur', hint: 'Le chef sauveteur : la console des tickets' },
      chefInspecteur: { name: 'Gardien du phare', hint: 'Le registre de toutes les relectures, et ce que chaque projet exige avant de livrer' },
      archiviste: { name: 'Hôtesse', hint: 'L’hôtesse de l’office : les archives des tâches closes, chercher, relire, rouvrir' },
      lecteur: { name: 'Un vacancier', hint: 'Plongé dans les albums · clic : le catalogue' },
    },
  },
  frame,
  cells: LIEUX.map((l) => [r2(l.x), r2(l.z)]),
  zoneSize: { w: 6.2, d: 4.4 },
  slots: PLACES[0].slots,
  places: PLACES,
  // Tenues d'été : chemises de lin, hibiscus, verre de mer, lavande, pêche ; shorts clairs ou ardoise. Jamais les
  // couleurs d'état.
  looks: [
    { shirt: '#F3EEE3', pants: '#46606A', hair: '#2B1D14', skin: '#E0B48F', hairStyle: 'short' },
    { shirt: '#E7A9B8', pants: '#E9DFC9', hair: '#111111', skin: '#8D5A3B', hairStyle: 'long' },
    { shirt: '#9EC1BE', pants: '#3F4B5E', hair: '#C9A27A', skin: '#F5DCC4', hairStyle: 'bun' },
    { shirt: '#B9A9DC', pants: '#E9DFC9', hair: '#5A3A22', skin: '#C68A62', hairStyle: 'short' },
    { shirt: '#E9C9A8', pants: '#46606A', hair: '#E8E0D0', skin: '#F1D0B5', hairStyle: 'long' },
    { shirt: '#D98FA6', pants: '#3F4B5E', hair: '#2B1D14', skin: '#5C3A26', hairStyle: 'bun' },
    { shirt: '#F6F1E7', pants: '#8A6A4C', hair: '#3A2A20', skin: '#8D5A3B', hairStyle: 'short' },
    { shirt: '#A7B6C9', pants: '#E9DFC9', hair: '#111111', skin: '#E9C3A0', hairStyle: 'long' },
    { shirt: '#E3B7A0', pants: '#3F4B5E', hair: '#7A5232', skin: '#F2D3B5', hairStyle: 'short' },
    { shirt: '#C8D8C4', pants: '#46606A', hair: '#2B1D14', skin: '#C68A62', hairStyle: 'bun' },
  ],
  // Toi, sur ton transat : chemise à fleurs hibiscus, short de lin.
  bossLook: { shirt: '#D77F9A', pants: '#E9DFC9', hair: '#3A2A20', skin: '#E3B48F', hairStyle: 'short' },
  // Le référent de chaque lieu en porte le responsable (people.js) : le barman de la paillote (tablier, torchon), le
  // moniteur de l'école de surf (casquette, planchette), le vieux pêcheur (casquette, gilet de toile), le gérant des
  // bungalows (gilet, planchette).
  leads: {
    paillote: { shirt: '#E7A9B8', pants: '#3F4B5E', apron: '#F3EEE3', prop: 'torchon' },
    surf: { shirt: '#9EC1BE', pants: '#46606A', hat: 'casquette', hatColor: '#F3EEE3', prop: 'planchette' },
    peche: { shirt: '#C8D8C4', pants: '#46606A', hat: 'casquette', hatColor: '#3F4B5E', vest: '#B8936C' },
    bungalows: { shirt: '#F3EEE3', pants: '#B8936C', vest: '#9EC1BE', prop: 'planchette' },
  },
  // Les habitants des services (main.js, sous le même nom que ceux de Mégapole) : l'inspecteur (un garde-côte en
  // chemise blanche et casquette ardoise) et le gardien du phare (képi à bandeau blanc), le chef sauveteur à l'accueil
  // du poste de secours, l'hôtesse de l'office du tourisme, un vacancier plongé dans les albums ; par-dessus leur tenue,
  // le gilet clair des secouristes (les enquêteurs du support).
  inspector: { shirt: '#F3EEE3', pants: '#3F4B5E', hair: '#2B1D14', skin: '#C68A62', hairStyle: 'short', hat: 'casquette', hatColor: '#3F4B5E', prop: 'planchette' },
  chefInspecteur: { shirt: '#46606A', pants: '#2E3A40', hair: '#E8E0D0', skin: '#8D5A3B', hairStyle: 'short', coat: '#3F4B5E', hat: 'kepi', hatColor: '#2E3A40', hatBand: '#F3EEE3', prop: 'planchette' },
  accueil: { shirt: '#F3EEE3', pants: '#E7A9B8', hair: '#111111', skin: '#F1D0B5', hairStyle: 'bun', hat: 'casquette', hatColor: '#F3EEE3', prop: 'feutre', propColor: '#46606A' },
  archiviste: { shirt: '#E7C2BC', pants: '#F3EEE3', hair: '#D8D8E4', skin: '#F5DCC4', hairStyle: 'bun', bowtie: '#9EC1BE', prop: 'feutre', propColor: '#9EC1BE' },
  lecteur: { shirt: '#9EC1BE', pants: '#E9DFC9', hair: '#C9A27A', skin: '#5C3A26', hairStyle: 'short', role: 'junior' },
  enqueteur: { vest: '#F3EEE3' },
};
