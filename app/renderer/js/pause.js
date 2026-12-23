// La pause dehors : un membre qui a terminé son travail depuis un moment (et n'attend rien de toi) sort de son lieu.
// Devant le bâtiment, il fume une cigarette, écoute de la musique ou regarde son téléphone ; un seul à la fois va
// taguer le mur de l'univers ; d'autres vont s'asseoir sur un banc, si l'univers en a (tout de suite, ou après un
// moment devant leur bâtiment ; certains n'en bougent jamais) ; l'univers peut en prévoir d'autres (extras). Il rentre à son poste dès qu'il se remet au travail.
// Les référents restent à leur place. Logique sans 3D (vérifiée par pause.test.js) ; la scène est dans main.js et
// people.js, les places dans l'univers (pauses, renvoyé par build).
import { asksQuestion } from './data.js';

export const BREAK_AFTER = 5 * 60 * 1000;

// Les activités de pause : devant son bâtiment (DEHORS), au mur (TAG, une seule place), sur un banc (BANC).
export const DEHORS = ['smoke', 'music', 'phone'];
export const TAG = 'tag';
export const BANC = 'bench';
// Ce qu'il fait assis sur son banc : il se repose en regardant autour de lui, regarde son téléphone ou écoute de la
// musique (rand : nombre entre 0 et 1).
export const ON_BENCH = ['bench', 'bench', 'bench', 'phone', 'music'];
export const benchActivity = (rand) => ON_BENCH[Math.min(ON_BENCH.length - 1, Math.floor(rand * ON_BENCH.length))];
// Devant son bâtiment depuis un moment (entre SIT_AFTER[0] et SIT_AFTER[1] secondes, au hasard), il va parfois
// s'asseoir sur un banc libre : une chance sur SIT_CHANCE à chaque fois.
export const SIT_AFTER = [120, 420];
export const SIT_CHANCE = 2;
// Certains ne bougent pas de devant leur bâtiment : tiré à sa sortie (rand : nombre entre 0 et 1), il y reste toute
// sa pause, si longue soit-elle, sans jamais aller au square (un sur STAY_CHANCE).
export const STAY_CHANCE = 2;
export const staysPut = (rand) => rand * STAY_CHANCE < 1;

// Part-il en pause ? Il a terminé (sans question en suspens) depuis BREAK_AFTER : stoppedAt, noté par le cœur quand
// il s'arrête de travailler. Un référent ne quitte jamais sa place ; celui qui attend ta réponse ou qui est bloqué
// reste à son poste, pour que tu le voies, tout comme celui qui prend sa pause café (il la prend à son bureau).
export function wantsBreak(a, now = Date.now()) {
  if (!a || a.referent || a.state !== 'done' || a.compacting || asksQuestion(a)) return false;
  return Number.isFinite(a.stoppedAt) && now - a.stoppedAt >= BREAK_AFTER;
}

// Son activité, tirée au hasard (rand : nombre entre 0 et 1) parmi les trois de devant son bâtiment, le mur (s'il est
// libre : tagFree, il n'a qu'une place) et un banc (s'il en reste un de libre : benchFree). Un univers peut changer
// ce qu'on fait devant son bâtiment (dehors : aux Alizés, une noix de coco au lieu d'une cigarette) et ajouter ses
// propres activités (extras : celles qui ont encore une place libre, la baignade, les hamacs, le volley…).
export function pickActivity(rand, tagFree, benchFree = false, { dehors = DEHORS, extras = [] } = {}) {
  const all = [...dehors, ...(tagFree ? [TAG] : []), ...(benchFree ? [BANC] : []), ...extras];
  return all[Math.min(all.length - 1, Math.floor(rand * all.length))];
}

// La première place libre devant son bâtiment (count places, taken : numéros pris), ou -1 s'il n'y en a plus.
export function freeSpot(count, taken) {
  for (let i = 0; i < count; i++) if (!taken.has(i)) return i;
  return -1;
}
