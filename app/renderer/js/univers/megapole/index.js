// L'univers « Mégapole » : une ville cyberpunk sombre. Sa fiche (mots, plan, lieux, tenues, mini-carte), sa 3D (la
// ville après l'averse, le train aérien, les quatre lieux et leurs postes, le banc du chef, les lueurs dessinées par
// la carte graphique) et l'habillage de l'interface.
// Les personnages sont les blocs du Bureau, avec quelques détails cyberpunk (dress, dans postes.js) : bien plus
// lisibles de loin.
import fiche from './fiche.js';
import { build } from './decor.js';
import { buildZone, arrival } from './interieurs.js';
import { paintScreen, dress } from './postes.js';

export default {
  ...fiche, build, buildZone, paintScreen, arrival, dress,
  stylesheet: new URL('./style.css', import.meta.url).href,
};
