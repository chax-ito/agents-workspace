// L'univers « Les Alizés » : une île paradisiaque, le même monde que Mégapole sous un autre habillage (on passe de
// l'un à l'autre par le menu ⋯ › Univers). Sa fiche (mots, plan, lieux, tenues), sa 3D (l'île, la lumière selon
// l'heure, les lieux et les services vus de dehors, ton transat) et l'habillage léger de l'interface.
// Les écrans des postes sont ceux de Mégapole (postes.js) ; les tenues, celles de l'île (postes.js : panama, casque
// audio et lunettes de soleil, bob ; chapeau de paille pour le chef).
import fiche from './fiche.js';
import { build } from './decor.js';
import { buildZone, arrival } from './interieurs.js';
import { paintScreen } from '../megapole/postes.js';
import { dress } from './postes.js';

export default {
  ...fiche, build, buildZone, paintScreen, arrival, dress,
  stylesheet: new URL('./style.css', import.meta.url).href,
};
