// Notifications du bureau (Windows, ou navigateur en mode développement) : seulement ce qui est « à toi » (un membre
// attend ta réponse, te pose une question ou ne peut plus avancer). Une simple fin de tour va dans « À lire », sans
// t'interrompre. Seulement quand le Bureau n'est pas au premier plan (sinon la boîte le montre déjà), une par membre
// (la nouvelle remplace la précédente). Un clic ramène le Bureau sur sa fiche. Le menu ⋯ de la barre du haut les
// coupe ; le choix est retenu dans ce navigateur.
import { requestVerb } from './data.js';
import { unread } from './inbox.js';

const KEY = 'bureau.notifications';
const NOTIFY = new Set(['waiting', 'done', 'error']);
const clip = (s, n) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

// Ce qui compte pour savoir s'il y a du nouveau : son état, et la demande en cours quand il attend.
export const signature = (a) => ({ state: a.state, requestId: a.state === 'waiting' ? a.request?.id || null : null });

// La notification à montrer pour ce changement, ou null. prev : signature d'avant (null : membre qu'on découvre,
// au démarrage ou à son recrutement). where : sa tâche et son dépôt ; question : la question posée en texte à la
// fin d'un tour terminé (vide sinon).
export function notificationFor(prev, a, { where = '', question = '' } = {}) {
  if (!prev || !a || !NOTIFY.has(a.state)) return null;
  const now = signature(a);
  if (prev.state === now.state && prev.requestId === now.requestId) return null;
  // Une fin de tour sans question : « À lire », pas de notification. Déjà lu (la fin de tour d'une recrue, que son
  // référent reprendra) : rien non plus.
  if (a.state === 'done' && !question) return null;
  if (a.state !== 'waiting' && Number.isFinite(a.news) && !unread(a)) return null;
  const r = a.state === 'waiting' ? a.request : null;
  let title, detail;
  if (r?.tool === 'Question') [title, detail] = [`${a.name} te pose une question`, r.questions?.[0]?.question || r.detail];
  else if (r?.tool === 'Plan') [title, detail] = [`${a.name} propose un plan`, 'Son plan attend ta validation avant qu’il passe à l’action.'];
  else if (r) [title, detail] = [`${a.name} attend ta réponse`, `${requestVerb(r)} : ${r.detail}`];
  else if (a.state === 'waiting') [title, detail] = [`${a.name} attend ta réponse`, a.action];
  else if (a.state === 'done' && question) [title, detail] = [`${a.name} te pose une question`, question];
  else if (a.state === 'done') [title, detail] = [`${a.name} a terminé`, a.summary || a.action];
  else [title, detail] = [`${a.name} ne peut plus avancer`, a.action];
  return { id: a.id, title: clip(title, 100), body: [clip(where, 90), clip(detail, 180)].filter(Boolean).join('\n') };
}

// Le choix du chef (activées par défaut), gardé ici même si le stockage est indisponible.
let on = (() => { try { return globalThis.localStorage?.getItem(KEY) !== 'off'; } catch { return true; } })();
export const notificationsOn = () => on;
export function setNotificationsOn(v) {
  on = !!v;
  try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* stockage indisponible : le choix vaut pour cette session */ }
  return on;
}

// Le Bureau est-il sous les yeux du chef ? Fenêtre au premier plan et visible.
export const inSight = () => !document.hidden && document.hasFocus();
