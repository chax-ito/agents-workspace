// Vocabulaire visuel partagé : états, profils, autonomie. Les apparences des membres viennent de l’univers (univers/).

export const STATES = {
  idle:    { label: 'En pause',          color: '#7A808C', shape: 'circle' },
  working: { label: 'Au travail',        color: '#3FA9F5', shape: 'diamond' },
  waiting: { label: 'Attend ta réponse', color: '#FFD23F', shape: 'triangle' },
  error:   { label: 'Bloqué',            color: '#F2622E', shape: 'hexagon' },
  done:    { label: 'Travail terminé',   color: '#12B886', shape: 'square' },
};

export const STATE_ORDER = ['waiting', 'error', 'done', 'working', 'idle'];

export function stateIcon(state, size = 18) {
  const c = STATES[state].color;
  const o = 'stroke="#1F2330" stroke-width="1.6" stroke-linejoin="round"';
  const shapes = {
    circle: `<circle cx="12" cy="12" r="8" fill="${c}" ${o}/>`,
    diamond: `<polygon points="12,2.5 21.5,12 12,21.5 2.5,12" fill="${c}" ${o}/>`,
    triangle: `<polygon points="12,2.5 22,20.5 2,20.5" fill="${c}" ${o}/><rect x="11" y="9" width="2" height="6" rx="1" fill="#1F2330"/><circle cx="12" cy="17.4" r="1.2" fill="#1F2330"/>`,
    hexagon: `<polygon points="7,3 17,3 22,12 17,21 7,21 2,12" fill="${c}" ${o}/><path d="M9 9l6 6M15 9l-6 6" stroke="#fff" stroke-width="2" stroke-linecap="round"/>`,
    square: `<rect x="3" y="3" width="18" height="18" rx="3.5" fill="${c}" ${o}/><path d="M7.5 12.5l3 3 6-6.5" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>`,
  };
  return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true">${shapes[STATES[state].shape]}</svg>`;
}

// Ce que demande un membre qui attend une permission, en une phrase.
export function requestVerb(req) {
  if (!req) return 'Attend ta réponse';
  if (req.tool === 'Commande') return 'Veut lancer une commande';
  if (req.tool === 'Modification') return 'Veut modifier un fichier';
  if (req.tool === 'Web') return 'Veut consulter le web';
  if (req.tool === 'Chrome') return 'Veut agir dans ton navigateur';
  if (req.tool === 'Recrutement') return 'Veut recruter un membre';
  return `Veut utiliser l’outil ${req.tool}`;
}

export const ROLES = {
  senior: { label: 'Senior', model: 'Opus', hint: 'tâches complexes, architecture' },
  poly:   { label: 'Polyvalent', model: 'Sonnet', hint: 'développement courant' },
  junior: { label: 'Junior rapide', model: 'Haiku', hint: 'tâches simples et répétitives' },
};

export const AUTONOMY = {
  ask:   'Me demander avant chaque commande',
  edits: 'Autonome sur les fichiers, me demander pour les commandes',
  plan:  'Proposer un plan d’abord, puis me demander',
  auto:  'Mode auto : ne me demander qu’en cas de doute',
};
// En quelques mots, pour le résumé des réglages sur la fiche du membre.
export const AUTONOMY_SHORT = {
  ask: 'te demande tout',
  edits: 'fichiers libres',
  plan: 'plan d’abord',
  auto: 'mode auto',
};
// Ce que fait le mode auto, en une phrase (formulaire de recrutement, fiche du membre).
// Le référent d'une tâche (formulaire de recrutement, fiche du membre).
export const REFERENT_HINT = 'Le référent s’installe à un bureau à part. Il découpe le travail, recrute lui-même des membres dans les worktrees de la tâche (tu valides chaque recrutement), leur donne des consignes, reçoit leurs comptes rendus et te fait la synthèse. Les demandes de permission de ses recrues restent pour toi, et leur autonomie ne dépasse jamais la sienne.';
// L'accès à Chrome (formulaire de recrutement, fiche du membre).
export const CHROME_HINT = 'Le membre pilote ton navigateur Chrome (extension Claude in Chrome), par exemple pour tester son travail sur le serveur local. Il y voit les sites où tu es connecté : ses clics, saisies et navigations te sont soumis, sauf en mode auto sur une page locale. Regarder la page ne te demande rien.';
export const AUTO_HINT ='Un classificateur de Claude Code autorise seul les actions sûres et refuse les dangereuses ; il ne te demande qu’en cas de doute. Le bureau te soumet toujours les push et pull requests, et les commandes git qui changent un worktree partagé. Les autres worktrees de la tâche restent en lecture seule.';

// Erreurs passagères de l'API (pas un bug de la mission) : on peut simplement relancer.
export const TRANSIENT = new Set(['overloaded', 'network', 'server']);

// Un membre « terminé » dont le dernier message se finit sur une question attend en fait une réponse.
export function asksQuestion(a) {
  if (a.state !== 'done') return false;
  if (typeof a.question === 'boolean') return a.question;
  const last = String(a.report || '').trim().split(/\n\s*\n/).pop() || '';
  return /\?[\s*_`)»]*$/.test(last);
}
