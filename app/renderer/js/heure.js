// L'heure du monde : celle que montre la scène 3D (le ciel, la lumière, ce qui s'allume la nuit). Elle ne dépend plus
// du thème clair ou sombre de l'interface (theme.js). Par défaut, c'est l'heure du PC ; le chef peut la régler à la
// main (le curseur de la barre du haut), choix retenu dans ce navigateur ; « Maintenant » rend l'heure du PC.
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

// L'horloge du monde : l'heure réglée à la main (manual), sinon celle du PC (now). storage : où retenir le réglage.
export function createClock({ storage = null, now = () => new Date() } = {}) {
  const listeners = new Set();
  let manual = null;
  try {
    const v = storage?.getItem(KEY);
    if (v != null && v !== '' && Number.isFinite(Number(v))) manual = wrapHour(Number(v));
  } catch { /* stockage indisponible */ }
  const clock = {
    hour: () => manual ?? hourOf(now()),
    isManual: () => manual != null,
    // Régler l'heure (null : revenir à l'heure du PC). Le réglage est retenu.
    set(h) {
      manual = h == null || !Number.isFinite(Number(h)) ? null : wrapHour(Number(h));
      try { if (manual == null) storage?.removeItem(KEY); else storage?.setItem(KEY, String(manual)); } catch { /* stockage indisponible */ }
      clock.notify();
    },
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    notify() { for (const fn of listeners) fn(clock.hour(), manual != null); },
  };
  return clock;
}

// L'horloge du Bureau : retenue dans ce navigateur. Quand elle suit le PC, elle avance toutes les minutes.
export const clock = createClock({ storage: globalThis.localStorage || null });
if (globalThis.setInterval && globalThis.document) setInterval(() => { if (!clock.isManual()) clock.notify(); }, 60 * 1000);
