// L'heure du monde : celle que montre la scène 3D (le ciel, la lumière, ce qui s'allume la nuit). Elle ne dépend plus
// du thème clair ou sombre de l'interface (theme.js). Par défaut, c'est l'heure de l'univers s'il en a une (la
// Mégapole : minuit), sinon celle du PC ; le chef peut la régler à la main (le curseur de la barre du haut), et
// « Maintenant » fait suivre l'heure du PC : l'un et l'autre sont retenus dans ce navigateur.
// Les règles sont sans 3D (vérifiées par heure.test.js) ; l'univers en fait sa lumière (setHour, ou setNight).

const KEY = 'bureau.heure';

// Une heure ramenée entre 0 (inclus) et 24 (exclu).
export const wrapHour = (h) => ((h % 24) + 24) % 24;
// L'heure d'une date, en heures décimales (17 h 30 → 17,5).
export const hourOf = (d = new Date()) => d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600;

// La part de nuit d'une heure, de 0 (plein jour) à 1 (nuit noire) : l'aube va de 5 h à 7 h 30, le crépuscule de 18 h
// à 21 h ; entre les deux, une courbe douce (ni marche, ni pente raide au milieu).
export const DAWN = [5, 7.5], DUSK = [18, 21];
const smooth = (t) => t * t * (3 - 2 * t);
export function nightOf(hour) {
  const h = wrapHour(hour);
  if (h >= DAWN[1] && h <= DUSK[0]) return 0;
  if (h > DUSK[1] || h < DAWN[0]) return 1;
  if (h < DAWN[1]) return 1 - smooth((h - DAWN[0]) / (DAWN[1] - DAWN[0]));
  return smooth((h - DUSK[0]) / (DUSK[1] - DUSK[0]));
}
// Fait-il nuit ? (pour un univers qui n'a que le jour et la nuit.)
export const isNightHour = (hour) => nightOf(hour) >= 0.5;

// L'heure lisible : « 7 h 05 », « 23 h 30 ».
export function formatHour(hour) {
  let h = Math.floor(wrapHour(hour)), m = Math.round((wrapHour(hour) - h) * 60);
  if (m === 60) { h = (h + 1) % 24; m = 0; }
  return `${h} h ${String(m).padStart(2, '0')}`;
}

// Le réglage retenu quand le chef a choisi de suivre l'heure du PC (« Maintenant »).
const PC = 'pc';

// L'horloge du monde. Trois modes : l'heure réglée à la main ('manual'), celle du PC choisie par « Maintenant »
// ('pc'), ou, sans choix, l'heure par défaut de l'univers ('default' ; sans heure par défaut, c'est celle du PC).
// storage : où retenir le choix ; now : l'heure du PC ; fallback : l'heure par défaut (null : aucune).
export function createClock({ storage = null, now = () => new Date(), fallback = null } = {}) {
  const listeners = new Set();
  let manual = null, followPc = false;
  try {
    const v = storage?.getItem(KEY);
    if (v === PC) followPc = true;
    else if (v != null && v !== '' && Number.isFinite(Number(v))) manual = wrapHour(Number(v));
  } catch { /* stockage indisponible */ }
  const valid = (h) => h != null && h !== '' && Number.isFinite(Number(h));
  let byDefault = valid(fallback) ? wrapHour(Number(fallback)) : null;
  const clock = {
    mode: () => (manual != null ? 'manual' : followPc || byDefault == null ? 'pc' : 'default'),
    hour: () => manual ?? (clock.mode() === 'default' ? byDefault : hourOf(now())),
    isManual: () => manual != null,
    // L'heure par défaut de l'univers (null : aucune, on suit le PC), donnée au démarrage.
    setDefault(h) { byDefault = valid(h) ? wrapHour(Number(h)) : null; },
    // Régler l'heure (null : suivre l'heure du PC). Le choix est retenu.
    set(h) {
      manual = valid(h) ? wrapHour(Number(h)) : null;
      followPc = manual == null;
      try { storage?.setItem(KEY, manual == null ? PC : String(manual)); } catch { /* stockage indisponible */ }
      clock.notify();
    },
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    notify() { for (const fn of listeners) fn(clock.hour(), manual != null, clock.mode()); },
  };
  return clock;
}

// L'horloge du Bureau : retenue dans ce navigateur (l'heure par défaut de l'univers lui est donnée au démarrage, par
// main.js). Quand elle suit le PC, elle avance toutes les minutes.
export const clock = createClock({ storage: globalThis.localStorage || null });
if (globalThis.setInterval && globalThis.document) setInterval(() => { if (clock.mode() === 'pc') clock.notify(); }, 60 * 1000);
