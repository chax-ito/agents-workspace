// L'univers du Bureau : l'habillage de la scène 3D. Tout ce qui le compose est rangé dans son dossier
// (univers/<id>/) : le décor et sa lumière de jour et de nuit, les emplacements des tâches et leurs postes, les
// écrans, le trajet des recrues, les tenues des membres et les mots qui nomment le lieu dans l'interface. Le reste du
// Bureau (panneaux, conversation, visionneuse, branches, processus) n'en dépend pas.
//
// À la surface, Mégapole ou Les Alizés, au choix du chef (menu ⋯ › Univers ; le même monde, habillé autrement) ; sous
// la bouche de métro de Mégapole et dans la grotte des Alizés, le Quai 0 (univers caché, voir choix.js). En mode
// navigateur, ?univers=<id> dans l'adresse en ouvre un directement.
//
// Contrat d'un univers (objet exporté par défaut par univers/<id>/index.js).
//   Sa fiche (fiche.js, sans 3D, vérifiée par univers.test.js) :
//   - id, name : identifiant (le nom du dossier) et nom affiché ;
//   - words : les mots du lieu dans l'interface. brand (titre de la barre du haut), place.of / place.in
//     (« du secteur », « dans le secteur »), zone.a / zone.the / zone.each (« un lieu », « le lieu », « chaque lieu »).
//     Facultatif : services (le nom des trois services : commissariat pour le support, controle pour la relecture,
//     bibliotheque pour les archives ; name, the, of, hint, et wall : où sont les livraisons) et npcs (les habitants
//     de leurs salles : accueil, chefInspecteur, archiviste, lecteur ; name, hint). Sans eux, ceux de Mégapole ;
//   - frame : points [x, y, z] que la vue d'ensemble doit montrer en entier ;
//   - cells : centre [x, z] de chaque emplacement de tâche, au moins autant que MAX_TASKS (cœur) ;
//   - slots : les postes d'une tâche { x, z, rot } autour de son centre, autant que DESKS_PER_TASK (cœur) ;
//   - places : les lieux, un par emplacement ({ id, name, slots }, autant de postes que slots) ;
//   - zoneSize { w, d } : l'emprise d'une tâche (contour de l'emplacement libre) ;
//   - looks, bossLook : tenues des membres (dans l'ordre d'arrivée) et du chef { shirt, pants, hair, skin, hairStyle } ;
//   - leads : la tenue du référent, celle du responsable du lieu, par identifiant de lieu (places) ou default : shirt,
//     pants et ses accessoires (people.js : hat, apron, vest, coat, tie, bowtie, prop…) ;
//   - monde : le monde du cœur que montre l'univers, 'surface' par défaut ; un univers caché (CACHES dans choix.js)
//     montre le souterrain, dont rien ne remonte à la surface.
//   Sa 3D :
//   - build(scene, renderer) → { boss: { desk }, entrance, setNight(on), setHour?(h) } : le décor fixe, ses lumières
//     et l'heure du monde (heure.js) : setHour(h), de 0 à 24, s'il sait la montrer (aube, couchant…), sinon
//     setNight(on), le jour ou la nuit (renderer : pour régler l'exposition, les reflets ou le rythme des ombres) ;
//   - buildZone(scene, task) → { task, desks, group, center: [x, z], signAt: [x, y, z] } : l'emplacement d'une tâche
//     (task.cell) et ses postes. Tout son décor est dans group, retiré d'un coup quand la tâche est close. desks : les
//     postes des membres (autant que slots), puis la place du référent (desks[slots.length], lead: true, stand: true) :
//     le responsable du lieu, debout et sans écran (derrière le comptoir, à l'accueil…), avec son trajet comme les
//     autres postes. door (facultatif) { at: [x, y, z], hits } : la porte d'une pièce, d'où l'on ressort (un clic) ;
//   - paintScreen(desk, state, t, accent) : l'écran d'un poste, second canal d'état (accent : couleur du dépôt) ;
//   - arrival(desk, entrance) → { from, facing, path } : d'où part une recrue et son trajet jusqu'à son poste.
//   Un poste (desk) fournit seat (Vector3), facing, slot, task et hits (maillages cliquables de l'écran). Le modèle des
//   personnages et leurs postures (people.js) sont communs. Facultatif : group et cupAt (Vector3 dans le repère de
//   group), une place libre sur le plan de travail où s'accumulent les gobelets d'un membre fatigué (fatigue.js), et
//   cup(i), le i-ème récipient vide s'il n'est pas un gobelet (un groupe posé sur sa base : noix de coco, verre…).
//   Options :
//   - dress({ head, upper, arms, legs }, look) : accessoires des personnages (visière, casque, capuche…), selon
//     look.role (senior, poly, junior, ou boss pour le chef) ;
//   - animate(t, dt), renvoyé par build : ce qui bouge dans le décor (train, voitures, vapeur), appelé à chaque image ;
//   - stylesheet : adresse d'une feuille de style propre à l'univers (enseignes, étiquettes de lieux), appliquée
//     sous :root[data-univers="<id>"] ;
//   - passage, renvoyé par build : un passage vers un autre monde (la bouche de métro de Mégapole, la grotte des Alizés, l'escalier du Quai 0).
//     { to (univers caché où il mène, ou null pour remonter à la surface), hits (objets cliquables), at [x, y, z] (où
//     poser son étiquette, s'il en veut une : label) } ;
//   - pauses, renvoyé par build (avec places) : la pause dehors (pause.js, breaks.js). Ceux qui ont fini depuis un
//     moment sortent de leur lieu. spots(cell) : leurs places devant le bâtiment ({ x, z, facing }) ; route(cell, i) :
//     de la porte à la place i (points [x, z], le premier derrière la porte) ; le mur à taguer (une seule place) :
//     tagRoute(cell), standAt(o) (où se tenir pour peindre au décalage o), admireAt(), wallFacing, et wall, la
//     peinture : begin(rand) → { cans }, paint(elapsed, t) → { point, color, o, done }, finish(), stop(), pause().
//     Facultatif : benches() et benchRoute(cell, i), des bancs ({ x, z, y?, facing, pose? : 'lie' allongé, 'recline'
//     adossé }) ; dehors, ce qu'on fait devant son lieu (sinon cigarette, musique, téléphone) ; wall.activity, ce
//     qu'on fait au mur (sinon taguer ; aux Alizés, bâtir un château de sable) ; extras, les activités de l'univers
//     ({ [nom]: { places(), route(cell, i), acts?, update?(joueurs, t, dt) } } : baignade, hamacs, pêche, volley…).
//     Les points des trajets peuvent avoir une hauteur : [x, z, y] (ponton, rocher, dans l'eau) ;
//   - places, renvoyé par build : un univers à bâtiments (Mégapole). La vue d'ensemble montre la ville, chaque tâche
//     dans un bâtiment fermé surmonté d'une enseigne (état de ses membres, qui t'attend) ; un clic fait entrer dans
//     le bâtiment, et seul son intérieur est alors construit (buildZone) et dessiné. places fournit show(cell | null)
//     (montrer la ville ou l'intérieur d'un bâtiment), frame(cell) (points que la vue d'un intérieur cadre),
//     badgeAt(cell) (où flotte son enseigne), hits (objets cliquables, userData.cell) et occupied(cells, working)
//     (bâtiments occupés, et ceux où quelqu'un travaille). arrival part alors de la porte du bâtiment.
import megapole from './megapole/index.js';
import quaiZero from './quai-zero/index.js';
import alizes from './alizes/index.js';

import { CACHES, CLE_PASSAGE, CLE_SURFACE, pickUnivers, surfaces } from './choix.js';

export const UNIVERS = { [megapole.id]: megapole, [alizes.id]: alizes, [quaiZero.id]: quaiZero };

const asked = new URLSearchParams(globalThis.location?.search || '').get('univers');
let passage = null, chosen = null;
try { passage = globalThis.sessionStorage?.getItem(CLE_PASSAGE) ?? null; } catch { /* stockage indisponible */ }
try { chosen = globalThis.localStorage?.getItem(CLE_SURFACE) ?? null; } catch { /* stockage indisponible */ }
export const univers = UNIVERS[pickUnivers({ asked, passage, chosen }, Object.keys(UNIVERS))];

// Les univers de la surface, au choix du chef : { id, name }.
export const SURFACES = surfaces(Object.keys(UNIVERS)).map((id) => ({ id, name: UNIVERS[id].name }));

// Les noms des services et des habitants de leurs salles : ceux de l'univers, sinon ceux de Mégapole (le Quai 0 est
// sous elle).
export const noms = {
  services: univers.words.services || megapole.words.services,
  npcs: univers.words.npcs || megapole.words.npcs,
};

// Le monde du cœur que montre cet univers : la surface, sauf pour un univers caché (le souterrain).
export const monde = univers.monde || 'surface';

// Lu une seule fois, à l'arrivée : le membre à ouvrir (clic, sous terre, sur la notification d'un membre de la
// surface), et si l'on vient de prendre un passage (la scène apparaît alors en fondu depuis le noir).
const CLE_OUVRIR = 'bureau.passage.ouvrir', CLE_ARRIVEE = 'bureau.passage.arrivee', CLE_DEPUIS = 'bureau.passage.depuis';
const readOnce = (key) => {
  try {
    const v = globalThis.sessionStorage?.getItem(key) ?? null;
    globalThis.sessionStorage?.removeItem(key);
    return v;
  } catch { return null; }
};
export const aOuvrir = readOnce(CLE_OUVRIR);
export const arrivee = readOnce(CLE_ARRIVEE) === '1';

// Prendre un passage : descendre dans un univers caché (id), ou remonter à la surface (null). La page se recharge
// (la scène se reconstruit entièrement ; tâches, membres et conversations restent dans le cœur). ouvrir : un membre
// dont la fiche s'ouvrira en arrivant.
export function traverser(id = null, { ouvrir = null } = {}) {
  if (id && !CACHES.includes(id)) return;
  const url = new URL(location.href);
  const inUrl = url.searchParams.get('univers');
  let kept = true, from = null;
  try {
    // L'univers de surface demandé dans l'adresse (mode navigateur) : on y remontera.
    if (id && inUrl && !CACHES.includes(inUrl)) sessionStorage.setItem(CLE_DEPUIS, inUrl);
    if (!id) { from = sessionStorage.getItem(CLE_DEPUIS); sessionStorage.removeItem(CLE_DEPUIS); }
    if (id) sessionStorage.setItem(CLE_PASSAGE, id); else sessionStorage.removeItem(CLE_PASSAGE);
    if (ouvrir) sessionStorage.setItem(CLE_OUVRIR, ouvrir);
    sessionStorage.setItem(CLE_ARRIVEE, '1');
  } catch { kept = false; }
  // L'adresse l'emporte sur le passage : un univers demandé dans l'adresse suit le mouvement.
  if (id && (inUrl || !kept)) url.searchParams.set('univers', id);
  else if (!id && inUrl && CACHES.includes(inUrl)) {
    if (from && UNIVERS[from]) url.searchParams.set('univers', from); else url.searchParams.delete('univers');
  }
  if (url.href === location.href) location.reload(); else location.replace(url.href);
}

// Changer d'univers de surface (menu ⋯ › Univers) : le choix est retenu, et la page se recharge sur le nouvel
// univers (la scène se reconstruit ; tâches, membres et conversations restent dans le cœur). En mode navigateur, un
// univers demandé dans l'adresse suit le choix.
export function choisirSurface(id) {
  if (!UNIVERS[id] || CACHES.includes(id)) return;
  try { localStorage.setItem(CLE_SURFACE, id); } catch { /* stockage indisponible : l'adresse suffira */ }
  const url = new URL(location.href);
  if (url.searchParams.has('univers')) url.searchParams.set('univers', id);
  try { sessionStorage.setItem(CLE_ARRIVEE, '1'); } catch { /* stockage indisponible */ }
  if (url.href === location.href) location.reload(); else location.replace(url.href);
}

// L'univers se signale sur <html> (pour sa feuille de style), qu'il charge s'il en a une.
if (globalThis.document) {
  document.documentElement.dataset.univers = univers.id;
  if (univers.stylesheet) {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = univers.stylesheet;
    document.head.appendChild(link);
  }
}

// Début de phrase : « le lieu » → « Le lieu ».
export const upperFirst = (s) => s.charAt(0).toUpperCase() + s.slice(1);
