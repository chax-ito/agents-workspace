// Session simulée : imite une session Claude (actions, demande de permission, fin de mission) sans rien
// exécuter ni rien coûter. Elle sert tant que claude n'est pas connecté, et pour les tests.
// Elle cite les vrais fichiers du worktree pour rester crédible.
import { randomUUID } from 'node:crypto';
import { trackedFiles } from './git.js';
import { textOf } from './attachments.js';

// Pièces jointes d'une consigne : le membre simulé les regarde avant de s'y mettre.
const looks = (files) => (files || []).slice(0, 3).map((f) => (f.image ? `Regarde l’image ${f.name}` : `Lit la pièce jointe ${f.name}`));

// Le relecteur et l'enquêteur simulés rendent un vrai bloc JSON (remarques, analyse), pour essayer tout le circuit
// sans rien consommer. pick(i) : un fichier du dépôt qu'ils lisent. reads : les fichiers à relire, par dépôt
// ([{ repo, files }]) : le relecteur simulé dit les avoir lus, sauf le dernier quand il y en a plusieurs (pour qu'on
// voie le complément de relecture) ; le complément, lui, les lit tous.
function watcherReport(agent, pick, round, reads = []) {
  if (agent.kind === 'relecteur') {
    const complement = !!agent.relecture?.complement;
    const all = reads.flatMap((r) => (r.files || []).map((f) => [r.repo, f]));
    const lus = {};
    for (const [repo, f] of complement || all.length < 2 ? all : all.slice(0, -1)) (lus[repo] ||= []).push(f);
    if (complement) {
      const [repo, file] = all[0] || ['', pick(1)];
      const remarques = [{ gravite: 'detail', axe: 'conventions', depot: repo, fichier: file, ligne: 1, titre: 'En-tête de fichier sans explication (simulation)', scenario: 'Si quelqu’un ouvre ce fichier plus tard, alors il ne saura pas à quoi il sert.', suggestion: 'Ajouter une ligne de commentaire en tête.' }];
      const json = { verdict: 'conforme', resume: 'Complément simulé : les fichiers qui manquaient ont été lus.', lus, verifications: [], remarques };
      return { summary: 'Complément de relecture terminé (simulation)', report: `Complément terminé (simulation).\n\n\`\`\`json\n${JSON.stringify(json, null, 2)}\n\`\`\`` };
    }
    const remarques = [
      { gravite: 'bloquant', axe: 'bug', fichier: pick(1), ligne: 12, titre: 'Liste vide non gérée (simulation)', scenario: 'Si la liste reçue est vide, alors le premier élément est lu sans vérification et la page plante.', suggestion: 'Vérifier la longueur avant de lire le premier élément.' },
      { gravite: 'a_voir', axe: 'tests', fichier: pick(2), ligne: 3, titre: 'Comportement nouveau sans test (simulation)', scenario: 'Si quelqu’un modifie ce calcul plus tard, alors rien ne signalera une régression.', suggestion: 'Ajouter un test sur le cas nominal et le cas vide.' },
      { gravite: 'detail', axe: 'conventions', fichier: pick(3), ligne: 40, titre: 'Nom de variable peu parlant (simulation)', scenario: 'Si un autre développeur relit ce code, alors il devra deviner le rôle de « tmp ».', suggestion: 'Renommer « tmp » en « totalPanier ».' },
    ];
    // Seconde passe : une remarque ne résiste pas à la vérification.
    const kept = round > 1 ? remarques.filter((r) => r.gravite !== 'a_voir') : remarques;
    const json = { verdict: 'a_reprendre', resume: 'Relecture simulée : des remarques fictives pour voir le circuit complet.', lus, verifications: [{ commande: 'npm test', resultat: 'non_lance', detail: 'membre simulé : rien n’est lancé' }], remarques: kept };
    return { summary: 'Relecture terminée (simulation)', report: `Relecture terminée (simulation).\n\n\`\`\`json\n${JSON.stringify(json, null, 2)}\n\`\`\`` };
  }
  const n = [...String(agent.ticket || '')].reduce((s, c) => s + c.charCodeAt(0), 0);
  const reco = ['dev', 'manuel', 'rien'][n % 3];
  const json = {
    constat: 'Le client [CLIENT_1] décrit un blocage au moment du paiement (analyse simulée).',
    nature: reco === 'dev' ? 'bug' : reco === 'manuel' ? 'donnee' : 'utilisation',
    reproductible: reco === 'dev' ? 'oui' : 'inconnu',
    cause: { explication: `Hypothèse simulée : la règle de ${pick(1)} ne couvre pas ce cas.`, certitude: 'moyenne', fichiers: [{ depot: 'dépôt', fichier: pick(1), ligne: 42 }] },
    similaires: [],
    recommandation: reco,
    dev: reco === 'dev' ? { titre: 'Accepter le cas limite au paiement', depot: '', brief: `Corriger la vérification dans ${pick(1)} et ajouter un test.` } : null,
    manuel: reco === 'manuel' ? { etapes: ['Ouvrir la commande [COMMANDE_1] dans le back-office.', 'Corriger l’adresse de livraison.', 'Relancer l’expédition.'] } : { etapes: [] },
    reponse: 'Bonjour [CLIENT_1], merci pour votre message. Nous avons identifié le problème et revenons vers vous très vite.',
  };
  return { summary: 'Analyse terminée (simulation)', report: `Analyse du ticket terminée (simulation).\n\n\`\`\`json\n${JSON.stringify(json, null, 2)}\n\`\`\`` };
}

// files : pièces jointes de la mission ([{ name, image }]) ; chaque consigne peut aussi en avoir. filesRoot : le
// dossier dont il cite les fichiers (par défaut, son worktree). reads : les fichiers qu'un relecteur doit lire.
export function startSimSession(agent, { onEvent, firstPrompt, files: attached, speed = 1, filesRoot, reads }) {
  const timers = new Set();
  let files = ['README.md'];
  let step = 0, closed = false, paused = false, pendingId = null, busy = false;
  const later = (ms, fn) => { const t = setTimeout(() => { timers.delete(t); if (!closed && !paused) fn(); }, ms / speed); timers.add(t); };
  const clear = () => { for (const t of timers) clearTimeout(t); timers.clear(); };
  const pick = (i) => files[i % files.length];

  // Liste de tâches simulée (son avancement) : les étapes passent de « à faire » à « faite » au fil du travail.
  let todos = [];
  const planOf = (items, current) => {
    todos = items.map((text, i) => ({ text, active: text, status: i < current ? 'completed' : i === current ? 'in_progress' : 'pending' }));
    onEvent({ type: 'plan', todos });
  };
  const advance = (current) => { if (todos.length) planOf(todos.map((t) => t.text), current); };

  // Son contexte simulé : il se remplit à chaque tour (plus vite qu'en vrai, pour voir la fatigue venir), et la
  // pause café le vide presque.
  const WINDOW = 200000;
  let ctx = 9, resting = false;
  const sayContext = () => onEvent({ type: 'context', pct: ctx, tokens: Math.round((ctx / 100) * WINDOW), max: WINDOW });
  const tire = () => { ctx = Math.min(96, ctx + 13 + (step % 3) * 4); sayContext(); };
  // Fin de la pause café : réussie (son contexte se vide), ou interrompue par le chef.
  const rest = (ok) => {
    if (!resting) return;
    resting = false;
    const before = Math.round((ctx / 100) * WINDOW);
    if (ok) ctx = 11;
    onEvent({ type: 'compacting', on: false });
    onEvent({ type: 'compacted', ok, before: ok ? before : null, after: ok ? Math.round((ctx / 100) * WINDOW) : null, message: ok ? null : 'Pause café interrompue.', more: false });
    if (ok) sayContext();
  };

  function run(actions, then) {
    clear();
    busy = true;
    let i = 0;
    const next = () => {
      if (i < actions.length) { step++; onEvent({ type: 'working', action: actions[i++], log: 'step' }); later(2600, next); } else then();
    };
    next();
  }
  // Compte rendu en Markdown, comme celui d'une vraie session.
  let rounds = 0;
  const finish = () => {
    busy = false;
    advance(todos.length);
    if (agent.kind === 'relecteur' || agent.kind === 'enqueteur') {
      const r = watcherReport(agent, pick, ++rounds, reads);
      onEvent({ type: 'done', summary: r.summary, report: r.report });
      tire();
      return;
    }
    // Comme une vraie session : un résumé d'une ligne, pas toute la mission.
    const title = String(agent.mission || '').trim().split('\n')[0].slice(0, 80);
    const report = [
      `Mission « ${title} » terminée (simulation).`, '',
      '## Ce que j’ai fait', `- Lu \`${pick(0)}\` et \`${pick(1)}\` pour comprendre le projet`, `- Modifié \`${pick(2)}\``, '- Lancé les tests : **tout passe** (simulé)', '',
      'Rien n’a été réellement modifié : je suis un membre simulé.',
    ].join('\n');
    onEvent({ type: 'done', summary: `Mission « ${title} » terminée (simulation)`, report });
    tire();
  };
  // Une mission qui pose une question (« … ? ») : le membre simulé demande d'abord au chef de choisir.
  let question = null;
  const QUESTION = {
    question: 'Où veux-tu que je place cette fonctionnalité ?', header: 'Emplacement', multiSelect: false,
    options: [
      { label: 'Dans la page existante', description: 'Le plus simple : un bouton de plus là où l’utilisateur se trouve déjà.' },
      { label: 'Dans une nouvelle page', description: 'Plus de place, mais un écran de plus à maintenir.' },
      { label: 'Dans le menu', description: 'Accessible partout, moins visible.' },
    ],
  };
  const askQuestion = () => {
    busy = false;
    question = randomUUID();
    onEvent({ type: 'said', text: 'Avant de commencer, j’ai besoin de ton avis.' });
    onEvent({ type: 'waiting', request: { id: question, tool: 'Question', detail: QUESTION.question, full: QUESTION.question, why: null, questions: [QUESTION], title: null, reason: null, blockedPath: null, noAlways: true, defaultNo: false } });
  };
  const afterQuestion = (choice) => {
    onEvent({ type: 'said', text: choice ? `Merci ! Je pars sur : **${choice}**.` : 'D’accord, je choisis moi-même : la page existante, le plus simple.' });
    advance(2);
    run([`Modifie ${pick(2)}`, 'Lance les tests', 'Relit son travail'], finish);
  };

  const ask = () => {
    advance(1);
    // Le relecteur et l'enquêteur ne modifient rien : ils lisent encore un peu, puis rendent leur travail.
    if (agent.kind === 'relecteur' || agent.kind === 'enqueteur') { advance(2); run([`Lit ${pick(2)}`, `Cherche les appels de ${pick(1)}`, 'Rédige ses conclusions'], finish); return; }
    if (question === null && /\?/.test(agent.mission)) { askQuestion(); return; }
    // Mode auto : le « classificateur » simulé juge l'action sûre, le membre continue sans demander.
    if (agent.autonomy === 'auto') {
      onEvent({ type: 'working', action: 'Mode auto : action jugée sûre, il continue sans te demander', log: 'note' });
      later(1500, () => { advance(2); run([`Modifie ${pick(2)}`, 'Lance les tests', 'Relit son travail'], finish); });
      return;
    }
    busy = false;
    pendingId = randomUUID();
    const request = step % 2
      ? { tool: 'Commande', detail: 'npm test', full: 'npm test', why: 'Vérifier que rien n’est cassé' }
      : { tool: 'Modification', detail: pick(step + 3), full: `Modification simulée de ${pick(step + 3)}`, why: 'Appliquer la modification prévue' };
    onEvent({ type: 'waiting', request: { id: pendingId, ...request, title: null, reason: null, blockedPath: null, noAlways: false, defaultNo: false } });
  };

  const ready = trackedFiles(filesRoot || agent.worktreePath).then((list) => { if (list.length) files = list; }).catch(() => {}).finally(() => {
    later(900, () => {
      onEvent({ type: 'started', sessionId: `sim-${agent.id}` });
      sayContext();
      if (firstPrompt) {
        planOf(['Explorer le projet', 'Faire la modification', 'Lancer les tests', 'Relire et résumer'], 0);
        onEvent({ type: 'said', text: `Je commence par explorer le projet pour voir où intervenir. Ma mission : ${agent.mission}` });
        run([...looks(attached), `Lit ${pick(0)}`, `Cherche « ${agent.mission.split(' ')[0]} »`, `Lit ${pick(1)}`], ask);
      } else onEvent({ type: 'idle', action: 'Attend une consigne' });
    });
  });

  return {
    decide(requestId, decision) {
      if (requestId && requestId === question) { question = ''; afterQuestion(null); return true; }
      if (!requestId || requestId !== pendingId) return false;
      pendingId = null;
      if (decision === 'deny') run(['Cherche une autre approche', `Lit ${pick(4)}`], finish);
      else { advance(2); run([`Modifie ${pick(2)}`, 'Lance les tests', 'Relit son travail'], finish); }
      return true;
    },
    answer(requestId, answers) {
      if (!requestId || requestId !== question) return false;
      question = '';
      afterQuestion(Object.values(answers || {})[0] || null);
      return true;
    },
    pendingIds: () => (pendingId ? [pendingId] : question ? [question] : []),
    talk(content, attached) {
      // Une consigne pendant sa pause café : il la finit d'abord (en vrai, Claude Code la met en file).
      rest(true);
      paused = false;
      pendingId = null;
      if (question) question = '';
      planOf(['Appliquer ta consigne', 'Lancer les tests'], 0);
      run([...looks(attached), `Applique ta consigne : « ${textOf(content).slice(0, 60)} »`, `Modifie ${pick(5)}`, 'Lance les tests'], finish);
    },
    // La pause café : quelques secondes à résumer sa conversation, sans changer son état.
    compact() {
      if (closed || busy || resting) return false;
      resting = true;
      paused = false;
      onEvent({ type: 'compacting', on: true });
      later(3200, () => rest(true));
      return true;
    },
    isTurnActive: () => busy || resting,
    // L'autonomie est relue à chaque demande (agent.autonomy) : rien à faire de plus ici.
    async setMode() { return null; },
    async pause() {
      const was = busy || !!pendingId || resting;
      clear();
      paused = true;
      busy = false;
      pendingId = null;
      if (question) question = '';
      rest(false);
      return { interrupted: was, stillQueued: 0, cancelled: 0 };
    },
    close() { closed = true; clear(); },
    // Attend la fin de la lecture des fichiers (git tourne dans le worktree : Windows refuserait de le supprimer).
    closeAndWait() { closed = true; clear(); return ready.catch(() => {}); },
  };
}
