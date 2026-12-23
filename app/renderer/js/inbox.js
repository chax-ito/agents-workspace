// Ce que les membres ont à dire au chef, et où en est chaque tâche. Règles pures, sans DOM (testées dans
// inbox.test.js) : la boîte « À toi / À lire » (hud.js) et le tableau des tâches (tableau.js) s'en servent.
//
// Chaque membre compte ses nouvelles (news : fin de tour, blocage, demande) et ce que le chef en a lu (seenNews).
// C'est le cœur qui les tient : le « lu » survit au redémarrage et vaut dans les deux mondes.
//   - À toi : une décision qu'il attend (permission, question, plan), tant que le chef n'a pas répondu ; un blocage
//     ou une question posée en fin de tour, tant qu'ils ne sont pas lus.
//   - À lire : une fin de tour pas encore lue.
// Une fois lu, le membre quitte la boîte. Il reste visible dans sa tâche (la scène, le tableau).
import { asksQuestion } from './data.js';

export const unread = (a) => (Number(a?.news) || 0) > (Number(a?.seenNews) || 0);
export const isMine = (a) => a.state === 'waiting' || (unread(a) && (a.state === 'error' || asksQuestion(a)));
export const isToRead = (a) => unread(a) && a.state === 'done' && !asksQuestion(a);

const RANK = { waiting: 0, error: 1, done: 2 };

// { mine, toRead, reminders } : les décisions d'abord (la plus ancienne en tête), les lectures de la plus récente à
// la plus ancienne, et les tâches en attente dont le rappel est passé.
export function inboxOf(agents, tasks = []) {
  const mine = agents.filter(isMine).sort((x, y) => (RANK[x.state] ?? 3) - (RANK[y.state] ?? 3) || (x.stoppedAt || 0) - (y.stoppedAt || 0));
  const toRead = agents.filter(isToRead).sort((x, y) => (y.stoppedAt || 0) - (x.stoppedAt || 0));
  const reminders = tasks.filter((t) => t.wait?.due);
  return { mine, toRead, reminders };
}

// Où en est une tâche, en un mot, et ce qu'on y fait d'abord (le bouton principal du tableau). Les membres sont ceux
// de la tâche ; ses worktrees portent leur pull request (pr.state : OPEN, MERGED, CLOSED) quand elle est connue.
export const TASK_STATUS = {
  mine: { label: 'À toi', act: 'answer', actLabel: 'Répondre' },
  due: { label: 'À reprendre', act: 'resume', actLabel: 'Reprendre' },
  error: { label: 'Bloquée', act: 'blocked', actLabel: 'Voir le blocage' },
  working: { label: 'Au travail', act: 'open', actLabel: 'Ouvrir' },
  pr: { label: 'PR ouverte', act: 'open', actLabel: 'Ouvrir' },
  merged: { label: 'PR fusionnée', act: 'finish', actLabel: 'Clore la tâche' },
  rest: { label: 'Au repos', act: 'open', actLabel: 'Ouvrir' },
  empty: { label: 'Sans équipe', act: 'open', actLabel: 'Ouvrir' },
  wait: { label: 'En attente', act: 'resume', actLabel: 'Reprendre' },
};
// Ordre du tableau : ce qui demande le chef en premier, les tâches en attente à la fin.
export const STATUS_ORDER = ['mine', 'due', 'error', 'working', 'merged', 'pr', 'rest', 'empty', 'wait'];

export function taskStatus(task, members) {
  if (task.wait) return task.wait.due ? 'due' : 'wait';
  if (members.some(isMine)) return 'mine';
  if (members.some((a) => a.state === 'error')) return 'error';
  if (members.some((a) => a.state === 'working' || a.state === 'waiting')) return 'working';
  const prs = (task.worktrees || []).map((w) => w.pr).filter((p) => p?.state);
  if (prs.length && prs.every((p) => p.state === 'MERGED' || p.state === 'CLOSED') && prs.some((p) => p.state === 'MERGED')) return 'merged';
  if (prs.some((p) => p.state === 'OPEN')) return 'pr';
  return members.length ? 'rest' : 'empty';
}

// Les tâches dans l'ordre du tableau, chacune avec ses membres et son état. agents : tous les membres du monde.
export function boardOf(tasks, agents) {
  return tasks.map((task, i) => {
    const members = agents.filter((a) => a.task === task.id);
    return { task, members, status: taskStatus(task, members), i };
  }).sort((x, y) => STATUS_ORDER.indexOf(x.status) - STATUS_ORDER.indexOf(y.status) || x.i - y.i);
}

// Rappel d'une tâche mise en attente : les choix proposés, en millisecondes depuis maintenant (ou null : aucun).
// « Demain 9 h » et « lundi 9 h » tombent à 9 h, heure locale.
export function remindChoices(now = Date.now()) {
  const at9 = (days) => { const d = new Date(now); d.setDate(d.getDate() + days); d.setHours(9, 0, 0, 0); return d.getTime(); };
  const day = new Date(now).getDay();
  const toMonday = ((8 - day) % 7) || 7;
  return [
    { key: 'none', label: 'Pas de rappel', at: null },
    { key: 'tomorrow', label: 'Demain à 9 h', at: at9(1) },
    { key: '3d', label: 'Dans 3 jours', at: at9(3) },
    { key: 'monday', label: 'Lundi à 9 h', at: at9(toMonday) },
    { key: 'week', label: 'Dans une semaine', at: at9(7) },
  ];
}
