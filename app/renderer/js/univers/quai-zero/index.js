// L'univers « Quai 0 » : le monde caché, sous la place de Mégapole. Sa fiche (mots, plan, lieux, tenues, mini-carte), sa
// 3D (la station, la rame, l'escalier, ta cabine, les quatre lieux et leurs postes) et l'habillage de l'interface. Les
// écrans des postes et les tenues des habitants viennent de Mégapole (postes.js) : c'est la même ville, en dessous.
// Absent du menu des univers (choix.js, CACHES) : on y descend par la bouche de métro de la place.
import fiche from './fiche.js';
import { build } from './station.js';
import { buildZone, arrival } from './lieux.js';
import { paintScreen, dress } from '../megapole/postes.js';

export default {
  ...fiche, build, buildZone, paintScreen, arrival, dress,
  stylesheet: new URL('./style.css', import.meta.url).href,
};
