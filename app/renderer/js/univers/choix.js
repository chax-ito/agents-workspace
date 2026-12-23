// Le choix de l'univers, sans 3D (vérifié par univers.test.js) : les univers de la surface, les univers cachés, et la
// règle qui décide lequel ouvrir.

// L'univers de la surface ouvert par défaut, tant que le chef n'en a pas choisi un autre.
export const ACTIF = 'megapole';

// Les univers cachés : on y entre par un passage depuis un autre univers (la bouche de métro de Mégapole, la grotte des
// Alizés descendent au Quai 0) ; ils montrent un autre monde du cœur (le souterrain), dont rien ne remonte à la surface.
// Tous les autres sont des univers de la surface : le même monde (les mêmes tâches, les mêmes membres), habillé
// autrement ; le chef choisit le sien (menu ⋯ › Univers).
export const CACHES = ['quai-zero'];

// L'univers caché où l'on est descendu, dans le stockage de la session seulement : il survit au rechargement de la
// page, pas au redémarrage du Bureau, qui rouvre toujours à la surface.
export const CLE_PASSAGE = 'bureau.passage';
// L'univers de la surface choisi par le chef, retenu dans ce navigateur (il survit au redémarrage).
export const CLE_SURFACE = 'bureau.univers';

// Les univers de la surface, parmi ceux connus.
export const surfaces = (known = []) => known.filter((id) => !CACHES.includes(id));

// L'univers à ouvrir : celui demandé dans l'adresse (mode navigateur), sinon celui où l'on est descendu, sinon celui de
// la surface choisi par le chef, sinon celui par défaut. Un identifiant inconnu (univers retiré, adresse mal tapée,
// réglage d'une ancienne version) est ignoré ; un univers caché ne se choisit pas comme surface.
export function pickUnivers({ asked = null, passage = null, chosen = null } = {}, known = []) {
  const ok = (id) => !!id && known.includes(id);
  if (ok(asked)) return asked;
  if (ok(passage) && CACHES.includes(passage)) return passage;
  if (ok(chosen) && !CACHES.includes(chosen)) return chosen;
  if (ok(ACTIF)) return ACTIF;
  return surfaces(known)[0] || known[0];
}
