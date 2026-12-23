// Mode nuit du Bureau : le choix du chef (retenu dans ce navigateur), sinon le réglage clair ou sombre du système.
// Le choix se pose sur <html data-theme="…"> ; la feuille de style fait le reste (et suit le système sans choix).
const KEY = 'bureau.theme';
const media = window.matchMedia?.('(prefers-color-scheme: dark)');
const listeners = new Set();

// Le choix du chef : lu au démarrage, gardé ici même si le stockage est indisponible (il vaut alors pour la session).
let choice = (() => {
  try { const v = localStorage.getItem(KEY); return v === 'dark' || v === 'light' ? v : null; } catch { return null; }
})();
const stored = () => choice;
export const isDark = () => (choice ? choice === 'dark' : !!media?.matches);

function apply() {
  const v = stored();
  if (v) document.documentElement.dataset.theme = v; else delete document.documentElement.dataset.theme;
}
function notify() { const d = isDark(); for (const fn of listeners) fn(d); }

// Bascule jour ↔ nuit ; le choix est retenu.
export function toggleTheme() {
  const next = isDark() ? 'light' : 'dark';
  choice = next;
  try { localStorage.setItem(KEY, next); } catch { /* stockage indisponible : le choix vaut pour cette session */ }
  document.documentElement.dataset.theme = next;
  notify();
  return next;
}

export function onThemeChange(fn) { listeners.add(fn); }

// Sans choix du chef, le Bureau suit le système quand il change (passage automatique au thème sombre le soir…).
media?.addEventListener?.('change', () => { if (!stored()) notify(); });
apply();
