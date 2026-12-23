// Le bureau : projets, membres (agents), sessions et persistance. Partagé par Electron et par le mode navigateur.
import { EventEmitter } from 'node:events';
import { execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import * as git from './git.js';
import { existsSync, readFileSync } from 'node:fs';
import { findClaude, authStatus, bundledClaude } from './claude.js';
import { startSimSession } from './session-sim.js';
import * as delivery from './delivery.js';
import { readAttachments, saveAttachments, messageWith, attachLabel } from './attachments.js';
import { emptyLimits, fromUsage, fromRateLimit, probeUsage, overageLabel } from './usage.js';
import { createJournal } from './journal.js';
import * as review from './review.js';
import * as tracking from './tracking.js';
import * as processes from './processes.js';
import { createArchives, cleanSettings, filterEntries } from './archives.js';
import * as relecture from './relecture.js';
import * as skills from './skills.js';
import * as support from './support.js';
import { createJiraClient, demoClient, normalizeIssue, normalizeSite, periodJql, transitionChoices } from './jira.js';
import { maskTicket, maskText, unmask } from './masque.js';

// Les projets (dépôts git) sont enregistrés à part ; les lieux de la ville sont des tâches. Une tâche a un
// worktree par dépôt concerné (front, back…), et plusieurs membres peuvent travailler dans le même worktree.
// Ces limites valent pour chaque monde (voir WORLDS).
export const MAX_PROJECTS = 12;
export const MAX_TASKS = 4;
export const DESKS_PER_TASK = 6;
// Le poste du référent : un bureau à part, après les postes des membres (un référent au plus par tâche).
export const LEAD_SLOT = DESKS_PER_TASK;
// Les mondes du bureau : la surface (le bureau habituel) et le souterrain, un monde caché pour des projets à part,
// rangés dans un seul dossier (hiddenRoot : C:\Dev par défaut). Chaque projet et chaque tâche appartient à un monde,
// chaque membre à celui de sa tâche ; une tâche n'utilise que des projets de son monde, et chaque monde a ses propres
// emplacements. L'interface ne montre qu'un monde à la fois. Abonnement, limites et coût restent communs.
export const WORLDS = ['surface', 'souterrain'];
export const worldOf = (x) => (x?.world === 'souterrain' ? 'souterrain' : 'surface');
function checkWorld(w) {
  if (w === undefined || w === null || w === '') return 'surface';
  if (!WORLDS.includes(w)) throw new Error('Monde inconnu.');
  return w;
}
// Chemin réel d'un dossier : sous Windows, C:\Users\JEANDU~1 et C:\Users\jean.dupont sont le même dossier.
const realPath = (p) => fs.realpath(p).catch(() => path.resolve(p));
// Dossier des projets du souterrain : BUREAU_SOUTERRAIN s'il est donné, sinon C:\Dev (ou ~/Dev hors de Windows).
export function defaultHiddenRoot(env = process.env) {
  if (env.BUREAU_SOUTERRAIN) return path.resolve(env.BUREAU_SOUTERRAIN);
  return process.platform === 'win32' ? 'C:\\Dev' : path.join(os.homedir(), 'Dev');
}
// Couleur d'une tâche : celle de son emplacement dans la pièce (moquette de l'îlot).
const TASK_COLORS = ['#8E6BBF', '#D27BA0', '#A88A6A', '#5C8DA6'];
// Couleur d'un projet : repère de ses worktrees dans les îlots (écrans, étiquettes).
const PROJECT_COLORS = ['#2F7D9C', '#C0582E', '#4E8F55', '#B8862E', '#C24D7A', '#5468C4', '#2E8C82', '#9C5A3C', '#7A6FB0', '#6B7A3A', '#A0523D', '#3E6E8E'];
const NAMES = ['Léa', 'Hugo', 'Inès', 'Malik', 'Chloé', 'Tom', 'Sarah', 'Yanis', 'Nina', 'Adam', 'Zoé', 'Rayan', 'Lina', 'Noah', 'Jade', 'Sami', 'Emma', 'Lucas', 'Manon', 'Nathan', 'Camille', 'Enzo', 'Louise', 'Ilyes'];
const ROLES = new Set(['senior', 'poly', 'junior']);
// ask : tout demander ; edits : fichiers sans demander ; plan : plan à valider d'abord ; auto : le classificateur de
// Claude Code décide, le chef n'est consulté qu'en cas de doute (et pour ce que les règles du bureau lui réservent).
const AUTONOMY = new Set(['ask', 'edits', 'plan', 'auto']);
// L'autonomie d'une recrue ne dépasse jamais celle du référent qui la recrute.
const AUTONOMY_RANK = { ask: 0, plan: 0, edits: 1, auto: 2 };
const capAutonomy = (asked, lead) => {
  const a = AUTONOMY.has(asked) ? asked : 'ask';
  return AUTONOMY_RANK[a] <= (AUTONOMY_RANK[lead] ?? 0) ? a : lead;
};
const ROLE_LABELS = { senior: 'Senior (Opus)', poly: 'Polyvalent (Sonnet)', junior: 'Junior rapide (Haiku)' };
const AUTONOMY_LABELS = { ask: 'demande avant chaque commande', edits: 'autonome sur les fichiers', plan: 'plan à valider d’abord', auto: 'mode auto' };
const STATE_LABELS = { working: 'au travail', waiting: 'attend une décision du chef', error: 'bloqué', done: 'a terminé', idle: 'en pause' };
// Délai avant d'écrire au référent : les nouvelles qui arrivent ensemble partent dans un seul message.
const LEAD_DELAY = 3000;
const LEAD_NEWS_MAX = 20;
// La veille : une session au repos depuis une heure se ferme. Le cache de sa conversation a expiré de toute façon
// (même durée que CACHE_TTL dans fatigue.js), la rouvrir ne coûte donc rien de plus. Relevé toutes les 5 minutes.
export const SLEEP_AFTER = 60 * 60000;
const SLEEP_SWEEP = 5 * 60000;
// Les PR ouvertes des tâches en attente sont relues toutes les 15 minutes (et peu après le démarrage) : une PR
// fusionnée ou fermée rend la tâche « à reprendre ».
const PR_WATCH = 15 * 60000;
const PR_WATCH_FIRST = 30000;
// Ce qu'une tâche en attente attend, en quelques mots ; ce que le chef note de son avancement, en une ligne.
const WAIT_REASON_MAX = 120;
const TASK_NOTE_MAX = 200;
// Son dernier message finit par une question (même règle que asksQuestion dans l'interface, data.js).
export const endsWithQuestion = (report) => /\?[\s*_`)»]*$/.test(String(report || '').trim().split(/\n\s*\n/).pop() || '');
// Modes que Claude Code applique quand il ne peut pas (ou plus) appliquer le mode auto demandé.
const NOT_AUTO = new Set(['default', 'acceptEdits', 'dontAsk']);
// Limites hebdomadaires propres à un modèle : elles n'arrêtent que les membres de ce profil.
const SCOPED_LIMITS = { seven_day_opus: ['senior'], seven_day_sonnet: ['poly'] };
const LIMIT_LABEL = 'En pause : limite de l’abonnement atteinte';
const STOP_LABEL = 'Arrêté à ta demande';
// D'où vient un message du chef, dans le journal de conversation.
const VIA = new Set(['consigne', 'relance', 'reprise']);
const fileNames = (att) => (att?.files || []).map((f) => f.name);
const PR_URL = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+$/;
const TICKET_KEY = /^[A-Z][A-Z0-9_]*-\d+$/;
// Clé du jour en heure locale (AAAA-MM-JJ).
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const andList = (xs) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} et ${xs[xs.length - 1]}` : xs[0] || '');
// Sous Windows, Main et main désignent la même branche.
const sameBranch = (x, y) => !!x && !!y && String(x).toLowerCase() === String(y).toLowerCase();
const clip = (s, n) => { const t = String(s ?? '').trim(); return t.length > n ? `${t.slice(0, n)}…` : t; };
// La relecture telle que l'interface la reçoit : sans les listes qui ne servent qu'au Bureau (fichiers à lire,
// empreintes des fichiers nouveaux).
const lightReview = (r) => (r && typeof r === 'object' ? { ...r, parts: (r.parts || []).map(({ files, fresh, ...p }) => p) } : r);
// Le verdict de la relecture d'une archive : celle de la tâche (ancien format : celle d'un de ses worktrees).
function archiveReview(e) {
  const r = e.review?.verdict ? e.review : (e.worktrees || []).find((w) => w.review?.verdict)?.review;
  return r ? { status: 'done', verdict: r.verdict, counts: r.counts || null } : null;
}
// Une archive pour une liste (panneau des archives, mur des livraisons) : sans brief, missions ni comptes rendus.
function archiveLight(e) {
  return {
    id: e.id, taskId: e.taskId, name: e.name, world: e.world || 'surface', branch: e.branch, color: e.color, createdAt: e.createdAt, closedAt: e.closedAt,
    cost: e.cost || 0, ticket: e.ticket || null, conv: !!e.conv, convPruned: !!e.convPruned,
    review: archiveReview(e),
    worktrees: (e.worktrees || []).map((w) => ({ projectId: w.projectId, project: w.project, color: w.color, branch: w.branch, pr: w.pr || null, commits: w.commits || 0, files: w.files ? { count: w.files.count, add: w.files.add, del: w.files.del } : null })),
    members: (e.members || []).map((m) => ({ name: m.name, role: m.role, kind: m.kind })),
  };
}
// Depuis quand un membre ne travaille plus (il attend une réponse, est en pause, bloqué ou a terminé) : stoppedAt,
// noté quand il s'arrête et effacé quand il reprend. Passer d'un arrêt à un autre (il attend, puis le chef le met en
// pause) ne remet pas le compteur à zéro. Gardé avec le bureau : un redémarrage ne fait pas oublier une longue attente.
// L'interface s'en sert pour envoyer au coin café ceux qui attendent depuis un moment. Chaque changement d'état passe
// par publicAgent avant d'être envoyé : c'est là qu'il est noté.
// La conversation à reprendre : seul un vrai identifiant de session se reprend (pas un « sim-… » d'un ancien membre
// simulé).
const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const resumeId = (a) => (a.mode === 'real' && SESSION_ID.test(a.sessionId || '') ? a.sessionId : undefined);

// Repartir à neuf : le premier message de la nouvelle conversation dit au membre où il en était (son dernier compte
// rendu et sa liste de tâches, gardés au moment où le chef a choisi de repartir à neuf), puis la consigne du chef.
// Sa mission et le brief sont déjà dans ses consignes d'équipe.
const HANDOFF_MAX = 6000;
export function handoffPrompt(handoff, text, { lead = false } = {}) {
  const lines = ['Tu reprends ton travail dans une nouvelle conversation : la précédente était devenue trop longue. Ta mission et le brief n’ont pas changé.'];
  const report = String(handoff?.report || '').trim();
  if (report) lines.push('', 'Ton dernier compte rendu, dans la conversation précédente :', '<compte_rendu>', report.length > HANDOFF_MAX ? `${report.slice(0, HANDOFF_MAX)}…` : report, '</compte_rendu>');
  const todos = (handoff?.todos || []).filter((t) => t?.text);
  if (todos.length) lines.push('', 'Ta liste de tâches à ce moment-là :', ...todos.map((t) => `- [${t.status === 'completed' ? 'x' : ' '}] ${t.text}`));
  lines.push('', lead ? 'Avant de continuer, refais le point sur ton équipe (outil equipe).' : 'Avant de continuer, regarde l’état de ton worktree (git status, git diff) pour retrouver ce qui est déjà fait.');
  lines.push('', 'Message du chef :', text);
  return lines.join('\n');
}

export function markStopped(a, now = Date.now()) {
  if (a.state === 'working') a.stoppedAt = null;
  else if (!a.stoppedAt) a.stoppedAt = now;
  return a;
}

// Nom lisible tiré d'une branche (migration) : feat/export-csv → Export csv.
function nameFromBranch(branch) {
  const s = String(branch || '').replace(/^(feat|fix|docs?|chore|refactor|test|perf)\//i, '').split('/').pop().replace(/[-_]+/g, ' ').trim();
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : 'Tâche';
}

export class Office extends EventEmitter {
  // secrets : le coffre du système pour le jeton Jira ({ available, encrypt(texte) → texte, decrypt(texte) → texte }).
  // Sans coffre (mode navigateur, tests), le jeton est gardé tel quel dans le dossier des données, et le Bureau le dit.
  constructor({ dataDir, forceMode = null, simSpeed = 1, hiddenRoot = defaultHiddenRoot(), secrets = null, jiraFetch = undefined }) {
    super();
    this.secrets = secrets;
    this.jiraFetch = jiraFetch;
    this.file = path.join(dataDir, 'bureau.json');
    this.hiddenRoot = path.resolve(hiddenRoot);
    this.forceMode = forceMode;
    this.simSpeed = simSpeed;
    this.data = { projects: [], tasks: [], agents: [], cost: {} };
    this.sessions = new Map();
    this.starting = new Map();
    this.reserved = new Set();
    this.limits = emptyLimits(false); // limites d'utilisation de l'abonnement (jauge de l'interface)
    this.delivering = new Set(); // worktrees en cours de livraison (identifiants de worktree)
    this.releasing = new Set(); // départs et suppressions de worktrees en cours
    this.closingProjects = new Set(); // projets en train d'être débranchés
    this.closingTasks = new Set(); // tâches en train d'être closes
    this.writing = Promise.resolve();
    this.warning = null;
    this.auth = { installed: false, loggedIn: false, method: 'none' };
    this.claudePath = null;
    // Journal de conversation de chaque membre (journaux/, à côté de bureau.json).
    this.journal = createJournal(path.join(dataDir, 'journaux'), {
      onError: (e) => {
        if (this.journalWarned) return;
        this.journalWarned = true;
        this.emit('toast', `L’historique des conversations n’a pas pu être enregistré : ${e.message}`);
      },
    });
    // Les archives des tâches closes (archives/, à côté de bureau.json) : fiches légères et conversations compressées.
    this.archives = createArchives(path.join(dataDir, 'archives'), {
      onError: (e) => this.emit('toast', `Archives : ${e.message}`),
    });
    this.lastSaid = new Map(); // membre → dernier message écrit pendant le tour en cours
    this.leadNews = new Map(); // référent → nouvelles de ses recrues pas encore transmises
    this.leadTimers = new Map();
    this.prLinks = new Map(); // « projet#numéro » → adresse d'une PR vue dans le suivi des branches
    // Processus lancés par le Bureau (serveurs de développement…) et derniers processus découverts.
    this.runner = processes.createRunner({ onChange: (list) => this.emit('processes', list) });
    this.discovered = new Map();
  }

  // Note une entrée dans le journal de conversation du membre et la transmet à l'interface.
  note(a, entry) {
    const e = this.journal.add(a.id, entry);
    this.emit('log', { id: a.id, entry: e });
    return e;
  }

  // Historique de la conversation d'un membre (les dernières entrées), pour la fiche et le dialogue.
  async conversation(id) {
    this.agentOrThrow(id);
    return this.journal.read(id);
  }

  async init() {
    await fs.mkdir(path.dirname(this.file), { recursive: true });
    let legacy = false;
    try {
      const saved = JSON.parse(await fs.readFile(this.file, 'utf8'));
      legacy = !Array.isArray(saved.tasks);
      this.data = { ...this.data, ...saved, tasks: Array.isArray(saved.tasks) ? saved.tasks : [] };
    } catch (e) {
      if (e.code !== 'ENOENT') {
        // Fichier illisible : on le met de côté au lieu de l'écraser, et on prévient.
        const kept = `${this.file}.illisible-${Date.now()}`;
        await fs.rename(this.file, kept).catch(() => {});
        this.warning = `Les données du bureau étaient illisibles. Elles ont été mises de côté dans ${kept}.`;
      }
    }
    if (legacy) {
      // Ancien bureau organisé par projet : une copie est gardée avant de passer aux tâches.
      await fs.copyFile(this.file, `${this.file}.avant-taches`).catch(() => {});
      this.migrateToTasks();
      this.save();
    }
    if (this.migrateReviews()) this.save();
    for (const a of this.data.agents) {
      a.requests = [];
      a.request = null;
      // Une pause café ne survit pas à la fermeture du Bureau (sa session non plus).
      a.compacting = false;
      // Un membre « terminé » ou « bloqué » garde son résumé ou son erreur ; seul un travail interrompu change d'état.
      if (a.state === 'working' || a.state === 'waiting') Object.assign(a, { state: 'idle', action: 'Session arrêtée : clique « Reprendre » pour continuer' });
      // Ses nouvelles (news) et ce que le chef en a lu (seenNews). Avant cette version, le « lu » restait dans le
      // navigateur : ce qu'il avait à dire est considéré comme lu.
      if (!Number.isFinite(a.news)) { a.news = 0; a.seenNews = 0; }
      // Membre d'une version sans historique : son journal commence par sa mission et son dernier message.
      this.journal.seed(a.id, [
        { kind: 'chef', via: 'mission', text: a.mission, t: Date.parse(a.createdAt) || Date.now() },
        { kind: 'info', text: 'Les échanges suivants n’ont pas été enregistrés : l’historique est tenu à partir de cette version du bureau.' },
        ...(a.report ? [{ kind: 'say', text: a.report }] : []),
        ...(a.state === 'done' ? [{ kind: 'end', outcome: 'done', text: a.summary || a.action }]
          : a.state === 'error' ? [{ kind: 'end', outcome: 'error', text: a.action, report: a.errorReport }] : []),
      ]);
    }
    if (this.data.limitBlock?.until > Date.now()) this.limits = { ...this.limits, block: this.data.limitBlock };
    else delete this.data.limitBlock;
    // Mode simulé forcé (tests, npm run web:sim) : inutile de lancer claude pour vérifier la connexion.
    if (this.forceMode === 'simulated') this.auth = { installed: false, loggedIn: false, method: 'none' };
    else await this.refreshAuth(false);
    // La jauge se remplit en arrière-plan (Claude Code démarre quelques secondes, sans requête au modèle).
    if (this.mode === 'real') this.refreshUsage().catch(() => {});
    // Le support : un enquêteur encore là d'une session précédente reprend son ticket ; le relevé des tickets repart.
    this.supportStart();
    // La veille des sessions au repos et les rappels des tâches en attente.
    this.remindTasks();
    clearInterval(this.sleepTimer);
    this.sleepTimer = setInterval(() => { this.sleepIdle().catch(() => {}); this.remindTasks(); }, SLEEP_SWEEP);
    this.sleepTimer.unref?.();
    // Pas en mode simulé (démonstrations, tests) : aucune requête à GitHub.
    clearInterval(this.prTimer);
    clearTimeout(this.prFirst);
    if (this.forceMode !== 'simulated') {
      const watch = () => { this.watchWaitingPrs().catch(() => {}); };
      this.prFirst = setTimeout(watch, PR_WATCH_FIRST);
      this.prTimer = setInterval(watch, PR_WATCH);
      this.prFirst.unref?.();
      this.prTimer.unref?.();
    }
    // Le plugin des skills des membres, refait s'il a disparu (dossier des données nettoyé à la main…) ou s'il porte
    // un autre nom (celui d'une version précédente).
    for (const w of WORLDS) {
      if (!this.skillsData().list.some((x) => x.world === w && x.members)) continue;
      const manifest = JSON.parse(await fs.readFile(path.join(this.membersPluginDir(w), '.claude-plugin', 'plugin.json'), 'utf8').catch(() => 'null'));
      if (manifest?.name !== skills.PLUGIN_NAME) await this.writeMembersSkills(w);
    }
    return this.getState();
  }

  get mode() {
    if (this.forceMode) return this.forceMode;
    return this.auth.loggedIn ? 'real' : 'simulated';
  }

  getState() {
    return {
      mode: this.mode, auth: this.auth, warning: this.warning,
      projects: this.data.projects.map((p) => this.publicProject(p)), tasks: this.data.tasks.map((t) => this.publicTask(t)), agents: this.data.agents.map((a) => this.publicAgent(a)),
      costToday: this.data.cost[today()] || 0, limits: this.limits, capacity: { projects: MAX_PROJECTS, tasks: MAX_TASKS, desks: DESKS_PER_TASK },
      hiddenRoot: this.hiddenRoot, support: this.supportState(),
    };
  }

  // La pull request d'un membre est celle de son worktree (partagée avec ses collègues du même worktree). Son monde
  // est celui de sa tâche.
  publicAgent(a) {
    markStopped(a);
    // halted : arrêté par le chef et pas encore relancé (sa fiche propose de reprendre son dernier message).
    // sleeping : en veille, sans session ouverte (rien en mémoire) ; sa prochaine consigne la rouvre.
    return { ...a, requests: [...(a.requests || [])], pr: this.worktreeOf(a)?.pr || null, world: this.agentWorld(a), halted: a.state === 'idle' && a.pausedFor === STOP_LABEL, sleeping: this.isAsleep(a) };
  }

  isAsleep(a) { return a.state !== 'working' && a.state !== 'waiting' && !this.sessions.has(a.id) && !this.starting.has(a.id); }

  // Les fiches des membres partis (past) et l'historique des relectures restent dans le cœur, pour l'archive.
  publicTask(t) {
    const { past, reviews, review, ...rest } = t;
    return { ...rest, review: lightReview(review), world: worldOf(t), worktrees: t.worktrees.map((w) => ({ ...w, delivering: this.delivering.has(w.id) })) };
  }

  publicProject(p) { return { ...p, world: worldOf(p) }; }

  agentWorld(a) { return worldOf(this.data.tasks.find((t) => t.id === a.taskId)); }

  // Ancien format (un îlot par projet, un worktree par membre) : chaque branche devient une tâche, avec un
  // worktree par projet qui l'utilise. Au-delà de MAX_TASKS, les membres rejoignent une tâche qui a de la place.
  migrateToTasks() {
    const d = this.data;
    d.tasks = [];
    d.projects.forEach((p, i) => { delete p.cell; p.color = PROJECT_COLORS[i % PROJECT_COLORS.length]; });
    const seats = (t) => d.agents.filter((a) => a.taskId === t.id).length;
    const groups = new Map();
    for (const a of d.agents) {
      const k = String(a.branch || a.id).toLowerCase();
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(a);
    }
    for (const list of groups.values()) {
      const branch = list[0].branch || '';
      let own = null;
      if (d.tasks.length < MAX_TASKS) {
        const cell = d.tasks.length;
        own = { id: randomUUID(), name: nameFromBranch(branch), brief: '', branch, cell, color: TASK_COLORS[cell], worktrees: [], createdAt: new Date().toISOString() };
        d.tasks.push(own);
      }
      for (const a of list) {
        const t = (own && seats(own) < DESKS_PER_TASK ? own : null) || d.tasks.find((x) => seats(x) < DESKS_PER_TASK) || d.tasks[d.tasks.length - 1];
        let wt = t.worktrees.find((w) => w.projectId === a.projectId && git.samePath(w.path, a.worktreePath));
        if (!wt) {
          wt = { id: randomUUID(), projectId: a.projectId, branch: a.branch, path: a.worktreePath };
          if (a.pr) wt.pr = a.pr;
          t.worktrees.push(wt);
        }
        const slot = seats(t);
        Object.assign(a, { taskId: t.id, worktreeId: wt.id, slot });
        delete a.pr;
      }
    }
  }

  // Ancien format des relectures (une par worktree, wt.review) : la plus récente devient celle de la tâche, les
  // autres rejoignent son historique. Renvoie true si quelque chose a changé.
  migrateReviews() {
    let changed = false;
    const name = (pid) => this.data.projects.find((p) => p.id === pid)?.name || 'dépôt';
    for (const task of this.data.tasks) {
      const old = task.worktrees.filter((w) => w.review).sort((x, y) => (x.review.at || x.review.startedAt || 0) - (y.review.at || y.review.startedAt || 0));
      if (!old.length) continue;
      changed = true;
      const last = old[old.length - 1];
      for (const w of old) {
        const { head, sig, ...r } = w.review;
        const part = { worktreeId: w.id, projectId: w.projectId, project: name(w.projectId), branch: w.branch, head: head || null, sig: sig ?? null };
        const review = { ...r, parts: [part], findings: (r.findings || []).map((f) => ({ ...f, worktreeId: w.id, projectId: w.projectId, project: part.project })) };
        if (w === last && !task.review) task.review = review;
        else if (review.status === 'done') (task.reviews ||= []).push(relecture.summaryOf(review));
        delete w.review;
      }
    }
    for (const a of this.data.agents) if (a.kind === 'relecteur' && 'reviewOf' in a) { delete a.reviewOf; changed = true; }
    return changed;
  }

  // ---------- Recherches ----------
  projectOrThrow(projectId) {
    const project = this.data.projects.find((p) => p.id === projectId);
    if (!project) throw new Error('Projet introuvable.');
    return project;
  }

  taskOrThrow(taskId) {
    const task = this.data.tasks.find((t) => t.id === taskId);
    if (!task) throw new Error('Tâche introuvable.');
    return task;
  }

  worktreeOf(a) {
    return this.data.tasks.find((t) => t.id === a.taskId)?.worktrees.find((w) => w.id === a.worktreeId) || null;
  }

  // { task, wt } pour un identifiant de worktree, ou null.
  findWorktree(worktreeId) {
    for (const task of this.data.tasks) {
      const wt = task.worktrees.find((w) => w.id === worktreeId);
      if (wt) return { task, wt };
    }
    return null;
  }

  membersOf(worktreeId) { return worktreeId ? this.data.agents.filter((a) => a.worktreeId === worktreeId) : []; }

  emitTask(task) { if (this.data.tasks.includes(task)) this.emit('task', this.publicTask(task)); }

  // La branche d'un projet ne sert qu'à une seule tâche à la fois (elle peut être reprise après sa clôture).
  branchFree(project, branch) {
    if (this.reserved.has(`${project.id}:branch:${branch.toLowerCase()}`)) throw new Error(`Un worktree est déjà en cours de création sur la branche ${branch} de ${project.name}.`);
    const owner = this.data.tasks.find((t) => t.worktrees.some((w) => w.projectId === project.id && sameBranch(w.branch, branch)));
    if (owner) throw new Error(`La branche ${branch} de ${project.name} est déjà utilisée par la tâche « ${owner.name} ».`);
  }

  refreshAuth(emit = true) {
    if (this.authCheck) return this.authCheck;
    this.authCheck = (async () => {
      const was = this.mode;
      this.claudePath = await findClaude();
      this.auth = await authStatus(this.claudePath);
      // Jauge : relue après une connexion, effacée hors des vraies sessions (un blocage en cours reste).
      if (this.mode === 'real' && was !== 'real') this.refreshUsage().catch(() => {});
      else if (this.mode !== 'real' && this.limits.available) this.limits = { ...emptyLimits(false), block: this.limits.block };
      if (emit) this.emit('state', this.getState());
      return this.getState();
    })().finally(() => { this.authCheck = null; });
    return this.authCheck;
  }

  // Écriture atomique (fichier temporaire puis renommage), une seule à la fois.
  save() {
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.flush(), 300);
  }

  flush() {
    clearTimeout(this.saveTimer);
    const snapshot = JSON.stringify(this.data, null, 2);
    this.writing = this.writing.then(async () => {
      const tmp = `${this.file}.tmp`;
      await fs.writeFile(tmp, snapshot);
      for (let i = 0; ; i++) {
        try { await fs.rename(tmp, this.file); break; } catch (e) {
          if (!['EPERM', 'EACCES', 'EBUSY'].includes(e.code) || i >= 10) throw e;
          await new Promise((r) => setTimeout(r, 50 * (i + 1)));
        }
      }
    }).catch((e) => this.emit('toast', `Sauvegarde impossible : ${e.message}`));
    return this.writing;
  }

  // Branche un dépôt dans un monde. Le souterrain n'accepte que les dépôts rangés dans son dossier (hiddenRoot). Un
  // dépôt ne vit que dans un seul monde ; le message reste discret, pour ne rien dire de l'autre.
  async addProject(dir, world) {
    world = checkWorld(world);
    if (!dir) throw new Error('Choisis le dossier d’un dépôt git.');
    const outside = `Ici, seuls les dépôts rangés dans ${this.hiddenRoot} se branchent.`;
    if (world === 'souterrain' && !(await this.inHiddenRoot(dir))) throw new Error(outside);
    let root;
    try { root = await git.repoRoot(dir); } catch { throw new Error(`${dir} n’est pas un dépôt git.`); }
    if (world === 'souterrain' && !(await this.inHiddenRoot(root))) throw new Error(outside);
    const existing = this.data.projects.find((p) => path.resolve(p.path).toLowerCase() === root.toLowerCase());
    if (existing && worldOf(existing) !== world) throw new Error('Ce dépôt est déjà branché ailleurs.');
    if (existing) return { ...this.publicProject(existing), existed: true };
    if (!(await git.hasCommits(root))) throw new Error('Ce dépôt n’a encore aucun commit : fais un premier commit avant de le brancher.');
    const mine = this.data.projects.filter((p) => worldOf(p) === world);
    if (mine.length >= MAX_PROJECTS) throw new Error(`${MAX_PROJECTS} projets au maximum dans cette version : débranche un projet inutilisé.`);
    const used = new Set(mine.map((p) => p.color));
    const color = PROJECT_COLORS.find((c) => !used.has(c)) || PROJECT_COLORS[mine.length % PROJECT_COLORS.length];
    const project = { id: randomUUID(), name: path.basename(root), path: root, color, base: await git.defaultBase(root), world };
    // Branché deux fois en même temps (double clic) : le premier arrivé l'emporte.
    const twin = this.data.projects.find((p) => git.samePath(p.path, root));
    if (twin) return { ...this.publicProject(twin), existed: true };
    this.data.projects.push(project);
    this.save();
    this.emit('project', this.publicProject(project));
    return this.publicProject(project);
  }

  // Les dépôts git rangés directement dans le dossier du souterrain, pour les brancher d'un clic. projectId : déjà
  // branché ici ; elsewhere : déjà branché à la surface (il ne peut pas l'être ici).
  async localRepos() {
    const root = await realPath(this.hiddenRoot);
    let entries;
    try { entries = await fs.readdir(root, { withFileTypes: true }); } catch { return { root, repos: [], missing: true }; }
    const repos = [];
    for (const e of entries) {
      if (!e.isDirectory() || e.name.startsWith('.') || e.name.endsWith('.worktrees')) continue;
      const p = path.join(root, e.name);
      if (!existsSync(path.join(p, '.git'))) continue;
      const known = this.data.projects.find((x) => git.samePath(x.path, p));
      repos.push({ name: e.name, path: p, projectId: known && worldOf(known) === 'souterrain' ? known.id : null, elsewhere: !!known && worldOf(known) !== 'souterrain' });
    }
    repos.sort((a, b) => a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' }));
    return { root, repos };
  }

  // Ce dossier est-il rangé dans celui du souterrain ?
  async inHiddenRoot(p) {
    return git.isInside(await realPath(this.hiddenRoot), await realPath(p));
  }

  // ---------- Tâches : les lieux de la ville ----------
  // Une tâche ouvre un worktree par projet choisi, tous sur la même branche (feat/export-csv dans le front et le back).
  // Un worktree qui existe déjà pour cette branche (laissé par une tâche close) est repris tel quel.
  // ticket : le ticket de support à l'origine de la tâche ({ key, url }), gardé jusque dans son archive.
  async createTask({ name, brief = '', branch, projectIds = [], world, ticket } = {}) {
    world = checkWorld(world);
    name = String(name || '').trim().slice(0, 80);
    brief = String(brief || '').trim();
    branch = String(branch || '').trim();
    if (!name) throw new Error('Donne un nom à la tâche.');
    if (!(await git.isValidBranchName(branch))) throw new Error('Ce nom de branche n’est pas accepté par git.');
    const ids = [...new Set((Array.isArray(projectIds) ? projectIds : [projectIds]).filter(Boolean).map(String))];
    if (!ids.length) throw new Error('Choisis au moins un projet pour cette tâche.');
    const projects = ids.map((id) => this.projectOrThrow(id));
    for (const p of projects) {
      if (worldOf(p) !== world) throw new Error(`Le projet ${p.name} n’est pas branché ici.`);
      if (this.closingProjects.has(p.id)) throw new Error(`Le projet ${p.name} est en train d’être débranché.`);
      this.branchFree(p, branch);
    }
    // Chaque monde a ses emplacements (cell) : une tâche du souterrain ne prend pas la place d'une tâche de la surface.
    const prefix = `cell:${world}:`;
    const used = new Set([...this.data.tasks.filter((t) => worldOf(t) === world).map((t) => t.cell), ...[...this.reserved].filter((k) => k.startsWith(prefix)).map((k) => Number(k.slice(prefix.length)))]);
    const cell = [...Array(MAX_TASKS).keys()].find((c) => !used.has(c));
    if (cell === undefined) throw new Error(`Le Bureau est plein : ${MAX_TASKS} tâches au maximum. Clos une tâche terminée pour en ouvrir une autre.`);
    // Tout est réservé avant la création des worktrees, pour que deux créations simultanées ne se marchent pas dessus.
    const keys = [`${prefix}${cell}`, ...projects.map((p) => `${p.id}:branch:${branch.toLowerCase()}`)];
    keys.forEach((k) => this.reserved.add(k));
    const task = { id: randomUUID(), name, brief, branch, cell, color: TASK_COLORS[cell], world, worktrees: [], createdAt: new Date().toISOString() };
    if (ticket && TICKET_KEY.test(String(ticket.key || ''))) task.ticket = { key: ticket.key, url: /^https:\/\/\S+$/.test(String(ticket.url || '')) ? ticket.url : null };
    // warnings : worktrees non créés ; notes : créés, mais depuis une copie principale qui n'a pas pu être mise à jour.
    const warnings = [];
    const notes = [];
    try {
      for (const p of projects) {
        try {
          const wtPath = await git.addWorktree(p.path, branch, { onNote: (n) => notes.push(`${p.name} : ${n}`) });
          task.worktrees.push({ id: randomUUID(), projectId: p.id, branch, path: wtPath });
        } catch (e) { warnings.push(`${p.name} : ${e.message}`); }
      }
    } finally {
      keys.forEach((k) => this.reserved.delete(k));
    }
    // Un projet débranché pendant la création : son worktree reste sur le disque, hors de la tâche.
    task.worktrees = task.worktrees.filter((w) => this.data.projects.some((p) => p.id === w.projectId));
    if (!task.worktrees.length) throw new Error(`Aucun worktree n’a pu être créé. ${warnings.join(' ')}`.trim());
    this.data.tasks.push(task);
    this.save();
    this.emitTask(task);
    return { ...this.publicTask(task), warnings, notes };
  }

  // Ajoute un dépôt à une tâche : son worktree, sur la branche de la tâche (ou celle demandée).
  async addTaskWorktree(taskId, projectId, branch) {
    const task = this.taskOrThrow(taskId);
    const project = this.projectOrThrow(projectId);
    branch = String(branch || task.branch || '').trim();
    if (this.closingTasks.has(taskId)) throw new Error('Cette tâche est en train d’être close.');
    if (this.closingProjects.has(projectId)) throw new Error(`Le projet ${project.name} est en train d’être débranché.`);
    if (worldOf(project) !== worldOf(task)) throw new Error(`Le projet ${project.name} n’est pas branché ici.`);
    if (task.worktrees.some((w) => w.projectId === projectId)) throw new Error(`${project.name} fait déjà partie de cette tâche.`);
    if (!(await git.isValidBranchName(branch))) throw new Error('Ce nom de branche n’est pas accepté par git.');
    this.branchFree(project, branch);
    const key = `${projectId}:branch:${branch.toLowerCase()}`;
    this.reserved.add(key);
    let wtPath;
    const notes = [];
    try { wtPath = await git.addWorktree(project.path, branch, { onNote: (n) => notes.push(n) }); } finally { this.reserved.delete(key); }
    if (!this.data.tasks.includes(task) || this.closingTasks.has(taskId)) throw new Error('La tâche a été close pendant la création du worktree : il reste dans les worktrees conservés du projet.');
    if (!this.data.projects.includes(project)) throw new Error('Le projet a été débranché pendant la création du worktree.');
    if (task.worktrees.some((w) => w.projectId === projectId)) throw new Error(`${project.name} fait déjà partie de cette tâche.`);
    const wt = { id: randomUUID(), projectId, branch, path: wtPath };
    task.worktrees.push(wt);
    this.save();
    this.emitTask(task);
    return { ...wt, notes };
  }

  // Nom et brief (contrat d'API, décisions communes). Le brief est donné aux membres au démarrage de leur session.
  // note : où en est la tâche, en une ligne (« Prochaine étape : recette du lot E »), notée par le chef.
  updateTask(taskId, { name, brief, note } = {}) {
    const task = this.taskOrThrow(taskId);
    if (name !== undefined) {
      const n = String(name || '').trim().slice(0, 80);
      if (!n) throw new Error('Donne un nom à la tâche.');
      task.name = n;
    }
    if (brief !== undefined) task.brief = String(brief || '').trim();
    if (note !== undefined) task.note = String(note || '').replace(/\s+/g, ' ').trim().slice(0, TASK_NOTE_MAX);
    this.save();
    this.emitTask(task);
    return this.publicTask(task);
  }

  // ---------- Une tâche en attente ----------
  // La tâche attend quelque chose qui ne dépend pas de l'équipe (une relecture, un retour client…) : ses membres
  // s'endorment tout de suite (sessions fermées avec ce qu'elles avaient lancé), les processus lancés par le Bureau
  // dans ses worktrees s'arrêtent, et elle se range. remindAt : quand le chef veut qu'on la lui rappelle (facultatif).
  // Déjà en attente : la raison et le rappel changent, l'attente garde son début.
  async setTaskWait(taskId, { reason, remindAt } = {}) {
    const task = this.taskOrThrow(taskId);
    const why = String(reason || '').replace(/\s+/g, ' ').trim().slice(0, WAIT_REASON_MAX);
    if (!why) throw new Error('Dis en quelques mots ce que la tâche attend.');
    let at = null;
    if (remindAt != null && remindAt !== '') {
      at = typeof remindAt === 'number' ? remindAt : Date.parse(remindAt);
      if (!Number.isFinite(at) || at <= Date.now()) throw new Error('Choisis une date de rappel à venir.');
    }
    if (this.closingTasks.has(taskId)) throw new Error('Cette tâche est en train d’être close.');
    if (task.worktrees.some((w) => this.delivering.has(w.id))) throw new Error('Une livraison de cette tâche est en cours : attends qu’elle soit terminée.');
    const members = this.data.agents.filter((a) => a.taskId === taskId);
    const busy = members.filter((a) => a.state === 'working' || a.state === 'waiting' || a.compacting || this.starting.has(a.id) || this.sessions.get(a.id)?.isTurnActive?.());
    if (busy.length) {
      const many = busy.length > 1;
      throw new Error(`${andList(busy.map((a) => a.name))} ${many ? 'sont' : 'est'} encore au travail : attends ${many ? 'qu’ils aient' : 'qu’il ait'} fini, ou mets-${many ? 'les' : 'le'} en pause, avant de mettre la tâche en attente.`);
    }
    task.wait = { reason: why, since: task.wait?.since || Date.now(), remindAt: at, due: false };
    this.save();
    this.emitTask(task);
    for (const a of members) await this.putToSleep(a, 'Tâche mise en attente');
    const keys = new Set(task.worktrees.map((w) => `w:${w.id}`));
    await Promise.all(this.runner.list().filter((m) => m.status === 'running' && keys.has(m.placeKey)).map((m) => this.runner.stop(m.id).catch(() => {})));
    return this.publicTask(task);
  }

  // La tâche reprend : le chef l'a décidé, ou il a donné une consigne à l'un de ses membres.
  endTaskWait(taskId) {
    const task = this.taskOrThrow(taskId);
    if (!task.wait) return this.publicTask(task);
    delete task.wait;
    this.save();
    this.emitTask(task);
    return this.publicTask(task);
  }

  // Les tâches en attente dont le rappel est passé : marquées « à reprendre » (l'interface les montre), le chef prévenu.
  remindTasks(now = Date.now()) {
    for (const task of this.data.tasks) {
      const w = task.wait;
      if (!w?.remindAt || w.due || w.remindAt > now) continue;
      w.due = true;
      this.save();
      this.emitTask(task);
      this.emit('toast', { text: `Rappel : la tâche « ${task.name} » attend « ${w.reason} ».`, world: worldOf(task) });
    }
  }

  // Les tâches en attente dont une PR ouverte vient d'être fusionnée ou fermée : la PR est mise à jour, la tâche
  // devient « à reprendre » (wait.event dit pourquoi) et le chef est prévenu. Une requête gh par PR ouverte ; rien si
  // gh n'est pas connecté. runGh : remplacé dans les tests. Renvoie les noms des tâches à reprendre.
  async watchWaitingPrs({ runGh } = {}) {
    if (typeof runGh !== 'function') runGh = undefined;
    const watched = this.data.tasks.flatMap((task) => (task.wait && !task.wait.due
      ? task.worktrees.filter((w) => w.pr?.number && w.pr.state === 'OPEN').map((wt) => ({ task, wt })) : []));
    if (!watched.length || this.watchingPrs) return [];
    this.watchingPrs = true;
    const due = [];
    try {
      if (!runGh && !(await delivery.ghStatus().catch(() => null))?.loggedIn) return [];
      for (const { task, wt } of watched) {
        const p = this.data.projects.find((x) => x.id === wt.projectId);
        if (!p) continue;
        const pr = await tracking.viewPr(p.path, wt.pr.number, runGh ? { runGh } : {}).catch(() => null);
        // Entre-temps, la tâche a pu être close, le worktree retiré ou la PR remplacée.
        if (!pr?.url || pr.number !== wt.pr?.number || !this.data.tasks.includes(task) || !task.worktrees.includes(wt)) continue;
        if (pr.state === wt.pr.state && pr.isDraft === !!wt.pr.isDraft) continue;
        this.setPr(task, wt, pr);
        const w = task.wait;
        if ((pr.state !== 'MERGED' && pr.state !== 'CLOSED') || !w || w.due) continue;
        w.due = true;
        w.event = `PR #${pr.number} ${pr.state === 'MERGED' ? 'fusionnée' : 'fermée sans fusion'}`;
        this.save();
        this.emitTask(task);
        this.emit('toast', { text: `La tâche « ${task.name} » peut reprendre : ${w.event}.`, world: worldOf(task) });
        due.push(task.name);
      }
    } finally { this.watchingPrs = false; }
    return due;
  }

  // Panneau de la tâche : brief, worktrees (état git, membres, PR) et membres.
  async taskInfo(taskId) {
    const task = this.taskOrThrow(taskId);
    const brief = (a) => ({ id: a.id, name: a.name, state: a.state, mission: a.mission, worktreeId: a.worktreeId });
    const worktrees = await Promise.all(task.worktrees.map(async (w) => {
      const p = this.data.projects.find((x) => x.id === w.projectId);
      const st = p ? await git.worktreeState(p.path, { worktreePath: w.path, branch: w.branch, base: p.base }).catch(() => ({ failed: true })) : { failed: true };
      return { ...st, ...w, projectName: p?.name || 'Projet débranché', projectColor: p?.color || null, base: p?.base || null, members: this.membersOf(w.id).map(brief), delivering: this.delivering.has(w.id) };
    }));
    const members = this.data.agents.filter((a) => a.taskId === taskId).map(brief);
    return { id: task.id, name: task.name, brief: task.brief, branch: task.branch, color: task.color, worktrees, members, review: relecture.summaryOf(task.review) };
  }

  // Retire un worktree de la tâche (personne ne doit y travailler). Sans suppression, il reste sur le disque et
  // apparaît dans les worktrees conservés de son projet. Mêmes garde-fous que pour toute suppression.
  async removeTaskWorktree(taskId, worktreeId, options = {}) {
    const task = this.taskOrThrow(taskId);
    const wt = task.worktrees.find((w) => w.id === worktreeId);
    if (!wt) throw new Error('Ce worktree ne fait plus partie de la tâche.');
    const busy = () => {
      const members = this.membersOf(wt.id);
      if (members.length) throw new Error(`${andList(members.map((a) => a.name))} ${members.length > 1 ? 'y travaillent' : 'y travaille'} encore : libère ${members.length > 1 ? 'ces membres' : 'ce membre'} d’abord.`);
    };
    busy();
    if (this.delivering.has(wt.id)) throw new Error('Une livraison de ce worktree est en cours : attends qu’elle soit terminée.');
    const key = `wt:${wt.id}`;
    if (this.releasing.has(key)) throw new Error('Ce worktree est déjà en cours de retrait.');
    const opts = { removeWorktree: !!options.removeWorktree, deleteBranch: !!options.removeWorktree && !!options.deleteBranch, force: !!options.force, forceBranch: !!options.forceBranch };
    const project = this.data.projects.find((p) => p.id === wt.projectId);
    const branchKey = `${wt.projectId}:branch:${String(wt.branch).toLowerCase()}`;
    this.releasing.add(key);
    this.reserved.add(branchKey);
    try {
      if (opts.removeWorktree) {
        if (!project) throw new Error('Le projet de ce worktree a été débranché.');
        const st = await git.worktreeState(project.path, { worktreePath: wt.path, branch: wt.branch, base: project.base });
        this.checkRemoval(st, opts, 'Ce worktree', wt.branch);
        busy();
      }
      return await this.detachWorktree(task, wt, project, opts);
    } finally {
      this.releasing.delete(key);
      this.reserved.delete(branchKey);
    }
  }

  // Sort un worktree de sa tâche, après avoir supprimé son dossier (et sa branche) si c'est demandé. L'appelant a
  // vérifié que personne n'y travaille et tient les réservations (wt:…, branche) pendant l'opération.
  async detachWorktree(task, wt, project, opts) {
    const out = opts.removeWorktree ? await this.removePost(project, { worktreePath: wt.path, branch: wt.branch }, opts) : { worktreeRemoved: false, branchDeleted: false, warning: null };
    // Suppression demandée mais impossible : le worktree reste dans la tâche, l'avertissement dit pourquoi.
    const detached = !opts.removeWorktree || out.worktreeRemoved;
    if (detached && task.worktrees.some((w) => w.id === wt.id)) {
      task.worktrees = task.worktrees.filter((w) => w.id !== wt.id);
      this.save();
      this.emitTask(task);
    }
    return { ...out, detached, path: wt.path, branch: wt.branch };
  }

  // Clôt une tâche : ses membres sont libérés (liste confirmée par le chef), ses worktrees propres peuvent être
  // supprimés ; les autres restent sur le disque, dans les worktrees conservés de leur projet. Les branches restent.
  // forceWorktrees { [id du worktree]: changesKey } : worktrees à supprimer malgré ce qu'ils contiennent, avec
  // l'empreinte des changements que le chef a vus. S'ils ont changé depuis (un membre a écrit en partant), le
  // worktree est gardé.
  async closeTask(taskId, options = {}) {
    const task = this.taskOrThrow(taskId);
    const members = this.data.agents.filter((a) => a.taskId === taskId);
    if (this.closingTasks.has(taskId)) throw new Error('Cette tâche est déjà en train d’être close.');
    if (members.some((a) => this.releasing.has(a.id)) || task.worktrees.some((w) => this.delivering.has(w.id) || this.releasing.has(`wt:${w.id}`))) {
      throw new Error('Une livraison, un départ ou un retrait de worktree est en cours dans cette tâche : attends qu’il soit terminé.');
    }
    if ([...this.reserved].some((k) => k.startsWith(`task:${taskId}:`))) throw new Error('Un recrutement est en cours dans cette tâche : attends qu’il soit terminé.');
    if (members.length && !options.releaseMembers) throw new Error(`Cette tâche a encore ${members.length} membre${members.length > 1 ? 's' : ''} : confirme ${members.length > 1 ? 'leur' : 'son'} départ pour la clore.`);
    if (Array.isArray(options.releaseMembers)) {
      const shown = new Set(options.releaseMembers);
      if (members.length !== shown.size || members.some((a) => !shown.has(a.id))) throw new Error('La liste des membres a changé : relis-la avant de clore la tâche.');
    }
    const out = { name: task.name, released: [], removedWorktrees: [], keptWorktrees: [] };
    this.closingTasks.add(taskId);
    try {
      for (const a of members) {
        await this.release(a.id);
        out.released.push(a.name);
      }
      // Ce que la tâche a produit, relu avant que ses worktrees ne soient supprimés : il ira dans son archive.
      const snapshot = await this.taskSnapshot(task);
      const forced = options.forceWorktrees && typeof options.forceWorktrees === 'object' ? options.forceWorktrees : {};
      for (const w of [...task.worktrees]) {
        const project = this.data.projects.find((p) => p.id === w.projectId);
        const force = Object.hasOwn(forced, w.id);
        const wanted = !!options.removeCleanWorktrees || force;
        if (!wanted || !project) { out.keptWorktrees.push({ path: w.path, reason: wanted ? 'projet débranché' : null }); continue; }
        const st = await git.worktreeState(project.path, { worktreePath: w.path, branch: w.branch, base: project.base });
        const risk = this.removalRisks(st);
        if (risk && !force) { out.keptWorktrees.push({ path: w.path, reason: risk }); continue; }
        if (risk && (st.changesKey ?? null) !== (forced[w.id] ?? null)) {
          out.keptWorktrees.push({ path: w.path, reason: 'son contenu a changé depuis l’affichage, rien n’a été supprimé' });
          continue;
        }
        const r = await this.removePost(project, { worktreePath: w.path, branch: w.branch }, { removeWorktree: true, force: !!risk });
        if (r.worktreeRemoved) out.removedWorktrees.push(w.path); else out.keptWorktrees.push({ path: w.path, reason: r.warning || 'non supprimé' });
      }
      if (this.data.agents.some((a) => a.taskId === taskId) || [...this.reserved].some((k) => k.startsWith(`task:${taskId}:`))) {
        throw new Error('Un membre a rejoint cette tâche pendant sa clôture : recommence.');
      }
      this.data.tasks = this.data.tasks.filter((t) => t.id !== taskId);
      this.save();
      // Ses pièces jointes n'ont plus de lecteur : elles disparaissent avec elle.
      await fs.rm(this.attachRoot(taskId), { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
      await fs.rm(this.leadHome(taskId), { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
      this.emit('task-removed', taskId);
      out.archived = await this.archiveTask(task, snapshot);
      return out;
    } finally {
      this.closingTasks.delete(taskId);
    }
  }

  // Dossier des pièces jointes d'une tâche (dans les données du bureau, hors des worktrees).
  attachRoot(taskId) {
    return path.join(path.dirname(this.file), 'pieces-jointes', String(taskId || 'sans-tache').replace(/[^\w-]/g, '_'));
  }

  // Le dossier de travail du référent d'une tâche : hors des dépôts, pour ses notes. Il part avec lui (ou avec la tâche).
  leadHome(taskId) {
    return path.join(path.dirname(this.file), 'referents', String(taskId || 'sans-tache').replace(/[^\w-]/g, '_'));
  }
  // Un membre sans worktree : le référent, qui supervise toute la tâche.
  supervises(a) { return !!a && !a.worktreeId && !!a.referent; }

  // ---------- Archives : ce qui reste d'une tâche close ----------
  // La fiche d'un membre qui quitte la tâche : gardée dans la tâche (task.past) jusqu'à sa clôture.
  memberRecord(a) {
    const p = this.data.projects.find((x) => x.id === a.projectId);
    return {
      id: a.id, name: a.name, role: a.role, kind: a.kind || (a.referent ? 'referent' : 'membre'), project: a.projectId ? p?.name || null : null,
      mission: clip(a.mission, 2000), summary: clip(a.summary, 400) || null, report: clip(a.report, 4000) || null,
      cost: a.cost || 0, mode: a.mode || null, joinedAt: Date.parse(a.createdAt) || null, leftAt: Date.now(),
    };
  }

  // Un membre quitte une tâche encore ouverte : sa fiche rejoint la tâche, et sa conversation est mise de côté pour
  // l'archive (si les archives en gardent). Un incident ici ne l'empêche pas de partir.
  async archiveMember(task, a) {
    try {
      (task.past ||= []).push(this.memberRecord(a));
      this.save();
      if (!cleanSettings(this.data.settings?.archives).keepConversations) return;
      const journal = await this.journal.read(a.id);
      if (journal.length) await this.archives.keepMember(task.id, { id: a.id, name: a.name, role: a.role, kind: a.kind || (a.referent ? 'referent' : 'membre') }, journal);
    } catch (e) {
      this.emit('toast', { text: `La conversation de ${a.name} n’a pas pu être archivée : ${e.message}`, world: worldOf(task) });
    }
  }

  // Ce que la tâche a produit dans chaque worktree, lu juste avant la suppression des worktrees : commits, noms des
  // fichiers changés et compteurs (jamais leur contenu), pull request, dernière relecture.
  async taskSnapshot(task) {
    const out = [];
    for (const w of task.worktrees) {
      const p = this.data.projects.find((x) => x.id === w.projectId);
      const item = { projectId: w.projectId, project: p?.name || 'dépôt', color: p?.color || null, branch: w.branch, pr: w.pr || null, commits: 0, files: null };
      if (p && existsSync(w.path)) {
        try {
          const ch = await review.changes(w.path, { base: p.base || 'main', scope: 'branch' });
          item.commits = ch.commitCount || 0;
          item.files = { count: ch.files.length, add: ch.files.reduce((n, f) => n + (f.add || 0), 0), del: ch.files.reduce((n, f) => n + (f.del || 0), 0), list: ch.files.slice(0, 60).map((f) => f.path) };
        } catch { /* illisible : la fiche s'en passe */ }
      }
      out.push(item);
    }
    return out;
  }

  // La fiche de la tâche close rejoint les archives, avec les conversations mises de côté. Une tâche où rien ne
  // s'est passé (aucun membre, aucun changement) n'est pas archivée.
  async archiveTask(task, snapshot) {
    try {
      const pending = await this.archives.takePending(task.id);
      const members = task.past || [];
      const worktrees = snapshot || [];
      const worked = members.length || worktrees.some((w) => w.pr || w.commits > 0 || w.files?.count);
      if (!worked) return null;
      const entry = {
        id: randomUUID(), taskId: task.id, name: task.name, world: worldOf(task), brief: clip(task.brief, 4000), branch: task.branch, color: task.color,
        createdAt: Date.parse(task.createdAt) || null, closedAt: Date.now(), worktrees, members, review: relecture.summaryOf(task.review), reviews: task.reviews || [],
        cost: Math.round((task.cost ?? members.reduce((n, m) => n + (m.cost || 0), 0)) * 10000) / 10000, ticket: task.ticket || null,
      };
      const conv = pending.map((m) => ({ name: m.name, role: m.role, kind: m.kind, entries: Array.isArray(m.entries) ? m.entries : [] }));
      const e = await this.archives.add(entry, conv, this.data.settings?.archives);
      this.emit('archives', { added: archiveLight(e) });
      return { id: e.id };
    } catch (err) {
      this.emit('toast', { text: `L’archive de la tâche ${task.name} n’a pas pu être écrite : ${err.message}`, world: worldOf(task) });
      return null;
    }
  }

  // Réglages des archives (conversations gardées ou non, plafond de place) : lus, ou changés puis appliqués.
  async archivesSettings(next) {
    if (next && typeof next === 'object') {
      this.data.settings = { ...(this.data.settings || {}), archives: cleanSettings({ ...cleanSettings(this.data.settings?.archives), ...next }) };
      this.save();
      await this.archives.prune(this.data.settings.archives);
      this.emit('archives', { settings: true });
    }
    return { settings: cleanSettings(this.data.settings?.archives), stats: await this.archives.stats() };
  }

  // Les archives d'un monde, filtrées : texte (q, aussi dans les conversations si inConversations), projet, période.
  async archivesList({ q = '', world, projectId, period = 'all', delivered = false, inConversations = false, limit = 300 } = {}) {
    const days = { '7d': 7, '30d': 30, '90d': 90, '365d': 365 }[period];
    let list = filterEntries(await this.archives.list(), { world: world ? checkWorld(world) : undefined, projectId: projectId || undefined, since: days ? Date.now() - days * 86400000 : undefined, delivered: !!delivered });
    let hits = new Map();
    const text = String(q || '').trim().slice(0, 200);
    if (text) {
      const byText = new Set(filterEntries(list, { q: text }).map((e) => e.id));
      if (inConversations) hits = await this.archives.searchConversations(text, new Set(list.map((e) => e.id)));
      list = list.filter((e) => byText.has(e.id) || hits.has(e.id));
    }
    return {
      entries: list.slice(0, Math.max(1, Math.min(1000, Number(limit) || 300))).map((e) => ({ ...archiveLight(e), match: hits.get(e.id) || null })),
      total: list.length, stats: await this.archives.stats(), settings: cleanSettings(this.data.settings?.archives),
    };
  }

  async archiveGet(id) {
    const e = await this.archives.get(String(id || ''));
    if (!e) throw new Error('Cette archive n’existe plus.');
    return e;
  }

  archiveConversation(id) { return this.archives.conversation(String(id || '')); }

  async archiveDelete(id) {
    const done = await this.archives.remove(String(id || ''));
    if (!done) throw new Error('Cette archive n’existe plus.');
    this.emit('archives', { removed: id });
    return true;
  }

  // ---------- Le relecteur : une relecture en lecture seule avant la livraison ----------
  // Un membre à part (kind 'relecteur'), rattaché à la tâche mais à aucun worktree : il relit tout le travail de la
  // tâche, ses dépôts ensemble (un worktree par dépôt), sans rien pouvoir y modifier. Son dossier de travail
  // (relectures/<id>) contient ce que le Bureau a préparé : dossier.md et un diff par dépôt (et, après une première
  // relecture, ce qui a changé depuis). Il rend ses remarques dans un bloc JSON, chacune rattachée à son dépôt ; le
  // Bureau les range dans la tâche, puis il repart.
  // task.review : { id, status, agentId, by, role, depth, startedAt, at, since, parts: [{ worktreeId, projectId, project,
  // branch, head, sig, diff }], verdict, summary, checks, findings: [{ …, worktreeId, projectId, project }], counts,
  // refuted }. Les relectures précédentes : task.reviews (résumés, pour l'archive).
  relectureRoot() { return path.join(path.dirname(this.file), 'relectures'); }
  rulesFile(projectId) { return path.join(path.dirname(this.file), 'regles-relecture', `${String(projectId || '').replace(/[^\w-]/g, '_')}.md`); }
  reviewerOf(task) { return this.data.agents.find((a) => a.kind === 'relecteur' && a.taskId === task.id) || null; }

  // Les règles de relecture d'un projet : ce que le chef a écarté, relu à chaque relecture. text : les remplacer.
  async relectureRules(projectId, text) {
    this.projectOrThrow(projectId);
    const file = this.rulesFile(projectId);
    if (typeof text === 'string') {
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, `${text.trim().slice(0, 20000)}\n`);
    }
    return { text: (await fs.readFile(file, 'utf8').catch(() => '')).trim() };
  }

  // Lance la relecture de toute la tâche : chaque dépôt qui a du travail par rapport à sa branche de base est relu,
  // les autres restent lisibles pour la cohérence. beforeDelivery : « relire avant chaque livraison » pour ces dépôts.
  // ---------- Les skills du Bureau (skills.js) ----------
  // Une bibliothèque par monde (rien du souterrain ne se montre à la surface) : data.skills.list, les skills importés
  // (chacun avec son monde, sa source et s'il est donné aux membres), et data.skills.review, la méthode de relecture
  // par défaut de chaque monde (l'identifiant d'un skill, ou null pour celle du Bureau). Les fichiers sont dans
  // skills/<monde>/bibliotheque/<id>/ ; ceux des membres forment le plugin skills/<monde>/membres/.
  skillsData() {
    const d = (this.data.skills ||= { list: [], review: {} });
    d.list ||= [];
    d.review ||= {};
    return d;
  }
  skillsRoot(world) { return path.join(path.dirname(this.file), 'skills', checkWorld(world)); }
  skillDir(s) { return path.join(this.skillsRoot(s.world), 'bibliotheque', s.id); }
  membersPluginDir(world) { return path.join(this.skillsRoot(world), 'membres'); }
  skillOrThrow(id, world) {
    const s = this.skillsData().list.find((x) => x.id === id && x.world === world);
    if (!s) throw new Error('Ce skill n’est plus dans le Bureau.');
    return s;
  }
  publicSkill(s) {
    return {
      id: s.id, name: s.name, description: s.description || '', origin: s.origin || '', importedAt: s.importedAt, updatedAt: s.updatedAt || s.importedAt,
      members: !!s.members, files: s.files || 1, warnings: s.warnings || [], refreshable: !!s.source?.path,
    };
  }

  skillsState({ world } = {}) {
    world = checkWorld(world);
    const d = this.skillsData();
    const list = d.list.filter((s) => s.world === world).sort((a, b) => a.name.localeCompare(b.name, 'fr'));
    return { list: list.map((s) => this.publicSkill(s)), review: list.some((s) => s.id === d.review[world]) ? d.review[world] : null };
  }

  // Les skills déjà installés sur ce poste : les tiens (~/.claude/skills) et ceux des dépôts branchés dans ce monde.
  async skillsInstalled({ world } = {}) {
    world = checkWorld(world);
    const projects = this.data.projects.filter((p) => worldOf(p) === world && existsSync(p.path)).map((p) => ({ name: p.name, path: p.path }));
    const mine = new Set(this.skillsData().list.filter((s) => s.world === world).map((s) => s.id));
    return (await skills.installedSkills({ projects })).map((f) => ({ ...f, id: skills.skillId(f.name), imported: mine.has(skills.skillId(f.name)) }));
  }

  // L'aperçu d'un skill avant de l'importer. source : { kind: 'dossier' | 'installe', path } ou { kind: 'fichier',
  // name, data (base64) } (un SKILL.md ou un .zip glissé dans le panneau). Il est gardé 30 minutes, tel que montré :
  // l'import écrit exactement ce que le chef a vu.
  async skillPreview(source = {}, { world } = {}) {
    world = checkWorld(world);
    let entries, label, src;
    if (source.kind === 'dossier' || source.kind === 'installe') {
      const dir = path.resolve(String(source.path || ''));
      if (!(await fs.stat(dir).catch(() => null))?.isDirectory()) throw new Error('Ce dossier est introuvable.');
      entries = await skills.readFolder(dir);
      label = 'ce dossier';
      src = { kind: source.kind, path: dir };
    } else if (source.kind === 'fichier') {
      const name = path.basename(String(source.name || '')).slice(0, 200);
      const data = Buffer.from(String(source.data || ''), 'base64');
      if (!data.length) throw new Error('Ce fichier est vide.');
      if (data.length > skills.LIMITS.bytes) throw new Error('Ce fichier est trop lourd pour un skill (plus de 8 Mo).');
      if (/\.zip$/i.test(name)) { entries = skills.unzip(data); label = 'ce .zip'; }
      else if (/\.md$/i.test(name)) { entries = [{ rel: 'SKILL.md', data }]; label = 'ce fichier'; }
      else throw new Error('Glisse un SKILL.md ou un .zip (ou choisis le dossier du skill).');
      src = { kind: 'fichier', file: name };
    } else throw new Error('Source de skill inconnue.');
    const found = skills.skillFrom(entries, label);
    const { fields, body } = skills.parseSkill(found.text);
    const fallback = found.root || (src.path ? path.basename(src.path) : String(src.file || '').replace(/\.(zip|md)$/i, ''));
    const name = String(fields.name || fallback || 'skill').trim().slice(0, 80);
    const id = skills.skillId(/^skill$/i.test(name) && fallback ? fallback : name);
    const files = found.files.map((f) => ({ rel: f.rel, size: f.data.length }));
    const now = Date.now();
    this.skillPreviews ||= new Map();
    for (const [k, v] of this.skillPreviews) if (now - v.at > 30 * 60 * 1000) this.skillPreviews.delete(k);
    while (this.skillPreviews.size >= 5) this.skillPreviews.delete(this.skillPreviews.keys().next().value);
    const previewId = randomUUID();
    const description = String(fields.description || '').trim();
    this.skillPreviews.set(previewId, { world, id, name, description, files: found.files, text: found.text, source: src, at: now });
    const existing = this.skillsData().list.find((s) => s.world === world && s.id === id);
    return {
      previewId, id, name, description, body: body.slice(0, 30000), truncated: body.length > 30000, files,
      warnings: skills.warningsFor(found.text, files), replaces: existing ? { importedAt: existing.importedAt, members: !!existing.members } : null,
      review: this.skillsData().review[world] === id,
    };
  }

  // Importe l'aperçu : le skill nettoyé rejoint la bibliothèque (à la place d'un skill du même nom). members : donné
  // aux membres ; review : devient la méthode de relecture par défaut de son monde.
  async skillImport(previewId, { members = true, review = false } = {}) {
    const p = this.skillPreviews?.get(previewId);
    if (!p) throw new Error('Cet aperçu a expiré : recommence l’import.');
    this.skillPreviews.delete(previewId);
    const d = this.skillsData();
    const existing = d.list.find((s) => s.world === p.world && s.id === p.id);
    const { text } = skills.cleanSkill(p.text, p.id);
    const files = p.files.map((f) => ({ rel: f.rel, size: f.data.length }));
    const origin = p.source.kind === 'fichier' ? `Fichier ${p.source.file}` : p.source.path;
    const entry = {
      id: p.id, world: p.world, name: p.name, description: p.description.slice(0, 1000), source: p.source, origin,
      importedAt: existing?.importedAt || Date.now(), updatedAt: Date.now(), members: !!members, files: files.length, warnings: skills.warningsFor(p.text, files),
    };
    await skills.writeSkill(this.skillDir(entry), p.files, text);
    if (existing) Object.assign(existing, entry); else d.list.push(entry);
    // La case « méthode de relecture par défaut » de l'aperçu (cochée d'avance si c'était déjà la sienne).
    if (review) d.review[p.world] = p.id;
    else if (d.review[p.world] === p.id) d.review[p.world] = null;
    await this.writeMembersSkills(p.world);
    this.save();
    return this.skillsState({ world: p.world });
  }

  skillCancel(previewId) { this.skillPreviews?.delete(previewId); return true; }

  async skillRemove(id, { world } = {}) {
    world = checkWorld(world);
    const s = this.skillOrThrow(id, world);
    const d = this.skillsData();
    d.list = d.list.filter((x) => x !== s);
    if (d.review[world] === id) d.review[world] = null;
    await fs.rm(this.skillDir(s), { recursive: true, force: true }).catch(() => {});
    await this.writeMembersSkills(world);
    this.save();
    return this.skillsState({ world });
  }

  async skillSetMembers(id, on, { world } = {}) {
    world = checkWorld(world);
    this.skillOrThrow(id, world).members = !!on;
    await this.writeMembersSkills(world);
    this.save();
    return this.skillsState({ world });
  }

  // La méthode de relecture par défaut de ce monde : un skill de sa bibliothèque, ou null (celle du Bureau).
  skillSetReview(id, { world } = {}) {
    world = checkWorld(world);
    if (id) this.skillOrThrow(id, world);
    this.skillsData().review[world] = id || null;
    this.save();
    return this.skillsState({ world });
  }

  async skillView(id, { world } = {}) {
    world = checkWorld(world);
    const s = this.skillOrThrow(id, world);
    const text = await fs.readFile(path.join(this.skillDir(s), 'SKILL.md'), 'utf8').catch(() => '');
    const files = (await skills.readFolder(this.skillDir(s)).catch(() => [])).map((f) => ({ rel: f.rel, size: f.data.length }));
    return { ...this.publicSkill(s), text, files };
  }

  // Réimporter depuis sa source (un dossier) : un nouvel aperçu, à valider comme un import.
  async skillRefresh(id, { world } = {}) {
    world = checkWorld(world);
    const s = this.skillOrThrow(id, world);
    if (!s.source?.path) throw new Error('Ce skill vient d’un fichier : glisse sa nouvelle version pour le remplacer.');
    return this.skillPreview({ kind: s.source.kind, path: s.source.path }, { world });
  }

  // Le plugin des membres de ce monde, réécrit après chaque changement (les écritures d'un monde se suivent).
  writeMembersSkills(world) {
    const ids = this.skillsData().list.filter((s) => s.world === world && s.members).map((s) => s.id);
    this.skillWrites ||= {};
    const run = (this.skillWrites[world] || Promise.resolve())
      .then(() => skills.writeMembersPlugin(this.membersPluginDir(world), path.join(this.skillsRoot(world), 'bibliotheque'), ids))
      .catch((e) => { this.emit('toast', { text: `Les skills des membres n’ont pas pu être préparés : ${e.message}`, world }); return null; });
    this.skillWrites[world] = run;
    return run;
  }

  // Ce que la session d'un membre reçoit en plus : le plugin des skills de son monde (pas l'inspecteur ni l'enquêteur,
  // qui ont leurs propres consignes).
  memberPlugins(agent) {
    if (agent.kind === 'relecteur' || agent.kind === 'enqueteur') return [];
    const world = this.agentWorld(agent);
    if (!this.skillsData().list.some((s) => s.world === world && s.members)) return [];
    const dir = this.membersPluginDir(world);
    return existsSync(path.join(dir, '.claude-plugin', 'plugin.json')) ? [{ type: 'local', path: dir }] : [];
  }

  // La méthode d'une relecture de ce monde : method 'bureau' (celle du Bureau), l'identifiant d'un skill, ou rien
  // (la méthode par défaut du monde). Rend le skill, ou null.
  reviewMethod(world, method) {
    const d = this.skillsData();
    const id = method === 'bureau' ? null : method || d.review[world] || null;
    if (!id) return null;
    const s = d.list.find((x) => x.world === world && x.id === id);
    if (!s && method) throw new Error('Cette méthode de relecture n’est plus dans le Bureau.');
    return s || null;
  }

  // La méthode que lit un inspecteur : le skill recopié dans son dossier de travail (methode/), ou null.
  methodContext(agent) {
    const m = agent.relecture?.method;
    if (!m) return null;
    const dir = path.join(agent.worktreePath, 'methode');
    try {
      const { body } = skills.parseSkill(readFileSync(path.join(dir, 'SKILL.md'), 'utf8'));
      return { name: m.name, body, dir };
    } catch { return null; }
  }

  async relectureStart(taskId, { role = 'senior', depth = 'rapide', autonomy = 'auto', beforeDelivery, method } = {}) {
    const task = this.taskOrThrow(taskId);
    role = ROLES.has(role) ? role : 'senior';
    autonomy = AUTONOMY.has(autonomy) ? autonomy : 'auto';
    depth = relecture.DEPTHS[depth] ? depth : 'rapide';
    const methodSkill = this.reviewMethod(worldOf(task), method);
    if (this.mode === 'real') this.notBlocked(role);
    if (this.closingTasks.has(task.id)) throw new Error('Cette tâche est en train d’être close.');
    const key = `review:${task.id}`;
    if (this.reserved.has(key) || this.reviewerOf(task)) throw new Error('Une relecture de cette tâche est déjà en cours.');
    if (!task.worktrees.length) throw new Error('Cette tâche n’a encore aucun dépôt : rien à relire.');
    const projectName = (pid) => this.data.projects.find((p) => p.id === pid)?.name || 'dépôt';
    const delivering = task.worktrees.find((w) => this.delivering.has(w.id));
    if (delivering) throw new Error(`Une livraison de ${projectName(delivering.projectId)} est en cours : attends qu’elle soit terminée.`);
    this.reserved.add(key);
    let home = null;
    try {
      // Ce que chaque dépôt a produit par rapport à sa branche de base.
      const read = await Promise.all(task.worktrees.map(async (wt) => {
        const project = this.data.projects.find((p) => p.id === wt.projectId);
        if (!project || !existsSync(wt.path)) return { wt, project, missing: true };
        const base = project.base || 'main';
        const [changes, log, head] = await Promise.all([
          review.changes(wt.path, { base, scope: 'branch' }),
          review.commits(wt.path, { base }).catch(() => ({ commits: [] })),
          git.git(wt.path, ['rev-parse', 'HEAD']).then((s) => s.trim()).catch(() => null),
        ]);
        return { wt, project, base, changes, commits: log.commits || [], head };
      }));
      // Sans sa branche de base, un dépôt ne montrerait que le non commité : les commits de la tâche passeraient sans
      // être relus. Le chef corrige la base (le panneau de la relecture la propose) avant de relancer.
      const lost = read.filter((x) => !x.missing && !x.changes.baseFound);
      if (lost.length) {
        const why = (x) => `la branche de base « ${x.base} » de ${x.project.name} ${x.changes.baseIssue === 'unrelated' ? 'n’a aucun ancêtre commun avec la branche de la tâche' : 'est introuvable (ni en local, ni sur origin)'}`;
        throw new Error(`Relecture impossible : ${lost.map(why).join(' ; ')}. Sans elle, les commits de la tâche ne seraient pas relus : choisis la bonne branche de base dans le panneau de la relecture, puis relance.`);
      }
      const work = read.filter((x) => !x.missing && (x.changes.files.length || x.changes.commitCount));
      if (!work.length) {
        throw new Error(read.every((x) => x.missing) ? 'Les dossiers des worktrees de cette tâche sont introuvables.'
          : 'Rien à relire : aucun dépôt de cette tâche n’a encore de changement par rapport à sa branche de base.');
      }
      if (typeof beforeDelivery === 'boolean') for (const x of work) x.project.reviewBeforeDelivery = beforeDelivery;
      const id = randomUUID();
      home = path.join(this.relectureRoot(), id);
      await fs.mkdir(home, { recursive: true });
      // La méthode choisie : le skill recopié dans son dossier de travail (il en lit aussi les fichiers de référence).
      if (methodSkill) await fs.cp(this.skillDir(methodSkill), path.join(home, 'methode'), { recursive: true });
      const methodRef = methodSkill ? { id: methodSkill.id, name: methodSkill.name } : null;
      // Une relecture déjà faite : pour chaque dépôt, ce qui a changé depuis (si son commit de départ existe encore).
      const prev = task.review?.status === 'done' ? task.review : null;
      const used = new Set();
      const parts = [];
      for (const x of work) {
        // Le diff de la branche, puis le contenu des fichiers nouveaux (jamais ajoutés à git) : il lit tout au même endroit.
        const [tracked, fresh] = await Promise.all([review.fullDiff(x.wt.path, { base: x.base }), review.untrackedPatch(x.wt.path)]);
        const diff = relecture.capDiff(tracked + fresh.text);
        const diffName = relecture.patchName('diff', x.project.name, used);
        await fs.writeFile(path.join(home, diffName), diff.text);
        const sig = relecture.changesSig(x.changes);
        const before = prev?.parts?.find((p) => p.worktreeId === x.wt.id);
        let since = null, sinceName = null;
        const freshChanged = !!before?.fresh && Object.entries(fresh.hashes).some(([f, h]) => before.fresh[f] !== h);
        if (before?.head && (before.head !== x.head || before.sig !== sig || freshChanged)) {
          // Ce qui a changé depuis : les fichiers nouveaux inchangés depuis la relecture précédente n'y sont pas.
          since = await Promise.all([review.fullDiff(x.wt.path, { since: before.head }), review.untrackedPatch(x.wt.path, { unchanged: (f, h) => before.fresh?.[f] === h })])
            .then(([t, u]) => relecture.capDiff(t + u.text)).catch(() => null);
          if (since) {
            sinceName = relecture.patchName('depuis', x.project.name, used);
            await fs.writeFile(path.join(home, sinceName), since.text);
          }
        }
        const reading = relecture.toRead(x.changes.files);
        parts.push({
          worktreeId: x.wt.id, projectId: x.project.id, project: x.project.name, branch: x.wt.branch, path: x.wt.path, head: x.head, sig,
          diff: diffName, since: sinceName, sinceTruncated: !!since?.truncated, truncated: diff.truncated, changes: x.changes, commits: x.commits,
          index: relecture.patchIndex(diff.text), lines: diff.text.split('\n').length,
          untracked: x.changes.files.filter((f) => f.untracked),
          members: this.membersOf(x.wt.id).map((a) => ({ name: a.name, mission: a.mission, summary: a.summary })),
          rules: (await fs.readFile(this.rulesFile(x.project.id), 'utf8').catch(() => '')).trim(),
          // Les fichiers qu'il doit lire (comparés à ce qu'il dira avoir lu), et l'empreinte des fichiers nouveaux.
          files: reading.files.slice(0, 1000), skipped: reading.skipped, fresh: Object.fromEntries(Object.entries(fresh.hashes).slice(0, 500)),
        });
      }
      const others = read.filter((x) => !x.missing && !work.includes(x)).map((x) => ({ project: x.project.name, branch: x.wt.branch, path: x.wt.path }));
      await fs.writeFile(path.join(home, 'dossier.md'), relecture.dossier({ task: task.name, brief: task.brief, preparedAt: Date.now(), parts, others, previous: prev }));
      if (this.reviewerOf(task) || !this.data.tasks.includes(task) || this.closingTasks.has(task.id)) throw new Error('La tâche a changé pendant la préparation de la relecture : recommence.');
      const taken = new Set(this.data.agents.map((a) => a.name));
      const name = relecture.NAMES.find((n) => !taken.has(n)) || `Inspecteur ${this.data.agents.length + 1}`;
      const since = parts.some((p) => p.since);
      const agent = {
        id: randomUUID(), name, kind: 'relecteur', taskId: task.id, worktreeId: null, projectId: parts[0].projectId, slot: null, branch: task.branch || parts[0].branch, worktreePath: home,
        role, autonomy, chrome: false, mission: `Relire le travail de la tâche ${task.name} (${andList(parts.map((p) => p.project))}) avant sa livraison`,
        state: 'working', action: 'Part du Bureau de contrôle', request: null, requests: [], cost: 0, sessionId: null, look: this.data.agents.length, mode: this.mode,
        createdAt: new Date().toISOString(), turnAt: Date.now(), relecture: { depth, pass: 1, retried: false, reviewId: id, method: methodRef },
      };
      // La relecture précédente rejoint l'historique de la tâche (pour son archive).
      if (prev) (task.reviews ||= []).push(relecture.summaryOf(prev));
      task.review = {
        id, status: 'running', agentId: agent.id, by: name, role, depth, autonomy, startedAt: Date.now(), since, method: methodRef,
        parts: parts.map((p) => ({ worktreeId: p.worktreeId, projectId: p.projectId, project: p.project, branch: p.branch, head: p.head, sig: p.sig, diff: p.diff, files: p.files, skipped: p.skipped, fresh: p.fresh })),
      };
      this.data.agents.push(agent);
      this.save();
      this.emitTask(task);
      this.emit('agent', { ...this.publicAgent(agent), justRecruited: true });
      this.note(agent, { kind: 'chef', via: 'mission', text: agent.mission });
      this.startSession(agent, { firstPrompt: relecture.firstPrompt({ depth, since, many: parts.length > 1 }) })
        .catch((e) => { if (!this.closing) this.onSessionEvent(agent.id, { type: 'error', message: e.message, kind: e.kind || null, checked: e.checked, report: null }); });
      const busy = this.data.agents.filter((a) => a.taskId === task.id && a.kind !== 'relecteur' && (a.state === 'working' || a.state === 'waiting'));
      return { ...this.publicAgent(agent), warning: busy.length ? `${andList(busy.map((a) => a.name))} ${busy.length > 1 ? 'travaillent' : 'travaille'} encore sur cette tâche : la relecture porte sur l’état actuel.` : null };
    } catch (e) {
      if (home && !this.data.agents.some((a) => a.worktreePath === home)) await fs.rm(home, { recursive: true, force: true }).catch(() => {});
      throw e;
    } finally {
      this.reserved.delete(key);
    }
  }

  // La tâche relue par cet inspecteur (sa relecture est celle de la tâche), ou null.
  reviewedBy(a) {
    const task = this.data.tasks.find((t) => t.id === a.taskId);
    return task?.review?.agentId === a.id ? task : null;
  }
  // Les dépôts qu'il relit : ceux de la relecture, ou pour un complément ceux où des fichiers manquaient.
  reviewedParts(a) {
    const task = this.reviewedBy(a);
    if (!task) return [];
    const comp = task.review.complement;
    return (comp?.agentId === a.id ? comp.parts : task.review.parts) || [];
  }
  // Les worktrees qu'il relit (le premier : celui où le relecteur simulé pioche ses fichiers).
  reviewedPaths(a) {
    const task = this.reviewedBy(a);
    return this.reviewedParts(a).map((p) => task.worktrees.find((w) => w.id === p.worktreeId)?.path).filter(Boolean);
  }

  // Fin d'un tour du relecteur : ses remarques sont lues. Bloc manquant : on le lui redemande une fois. Relecture
  // approfondie : une seconde passe essaie de réfuter les remarques importantes. Sinon, la relecture est rangée dans la
  // tâche, chaque remarque rattachée à son dépôt, et l'inspecteur repart.
  async relectureTurn(a, report) {
    const task = this.reviewedBy(a);
    if (!task || !this.data.agents.includes(a)) return;
    const st = a.relecture || (a.relecture = { depth: 'rapide', pass: 1, retried: false });
    const comp = task.review.complement?.agentId === a.id && task.review.complement.status === 'running' ? task.review.complement : null;
    const parsed = relecture.parseReview(report);
    if (!parsed) {
      if (!st.retried) {
        st.retried = true;
        this.save();
        await this.instruct(a.id, relecture.RETRY_PROMPT, { via: 'bureau', shown: 'Redonne ses remarques au format demandé', logText: 'Le Bureau lui redemande la liste de ses remarques, au format prévu.' }).catch(() => {});
        return;
      }
      // Un complément illisible : la relecture qu'il complétait reste telle quelle.
      task.review = comp ? { ...task.review, status: 'done', complement: { ...comp, status: 'unparsed', at: Date.now(), report: clip(report, 8000) } }
        : { ...task.review, status: 'unparsed', at: Date.now(), report: clip(report, 8000) };
      this.save();
      this.emitTask(task);
      this.emit('toast', { text: `${a.name} a fini, mais ses remarques sont illisibles : lis son compte rendu dans sa fiche.`, world: worldOf(task) });
      return;
    }
    if (st.depth === 'approfondie' && st.pass === 1 && parsed.findings.some((f) => f.severity !== 'detail')) {
      Object.assign(st, { pass: 2, firstCount: parsed.findings.length, retried: false, read: parsed.read });
      task.review = { ...task.review, status: 'verifying', firstCount: parsed.findings.length };
      this.save();
      this.emitTask(task);
      await this.instruct(a.id, relecture.verifyPrompt(parsed), { via: 'bureau', shown: 'Essaie de réfuter ses remarques importantes', logText: 'Seconde passe : le Bureau lui demande d’essayer de réfuter ses remarques importantes.' }).catch(() => {});
      return;
    }
    // Ce qu'il dit avoir lu, les deux passes comprises (null : il n'en a rien dit).
    const read = st.read || parsed.read ? [...(st.read || []), ...(parsed.read || [])] : null;
    const withPath = (list) => list.map((p) => ({ ...p, path: task.worktrees.find((w) => w.id === p.worktreeId)?.path || null }));
    const exists = (p, file) => !!p.path && existsSync(path.join(p.path, file));
    if (comp) { this.complementDone(task, a, parsed, read, withPath(comp.parts || []), exists); return; }
    const parts = withPath(task.review.parts || []);
    const findings = relecture.placeFindings(parsed.findings, parts, exists);
    // Chaque dépôt : combien de fichiers il devait lire, et ceux qu'il n'a pas dit avoir lus.
    const covered = (task.review.parts || []).map((p, i) => {
      if (!Array.isArray(p.files)) return p;
      const { files, ...rest } = p;
      return { ...rest, total: files.length, missing: relecture.unread(files, read, parts[i], parts) };
    });
    task.review = {
      ...task.review, status: 'done', at: Date.now(), verdict: parsed.verdict, summary: parsed.summary, checks: parsed.checks, findings, parts: covered,
      counts: relecture.counts(findings), refuted: st.firstCount != null ? Math.max(0, st.firstCount - findings.length) : null,
    };
    this.save();
    this.emitTask(task);
    const c = task.review.counts;
    const left = covered.reduce((n, p) => n + (p.missing?.length || 0), 0);
    this.emit('toast', { text: `${a.name} a relu ${task.name} : ${parsed.verdict === 'conforme' ? 'conforme' : `à reprendre, ${c.bloquant} bloquant${c.bloquant > 1 ? 's' : ''}`}${c.total ? ` · ${c.total} remarque${c.total > 1 ? 's' : ''}` : ''}${left ? ` · ${left} fichier${left > 1 ? 's' : ''} non lu${left > 1 ? 's' : ''}` : ''}.`, world: worldOf(task) });
    // Son travail est fait : il repart au Bureau de contrôle (sa conversation rejoint l'archive de la tâche).
    this.release(a.id).catch(() => {});
  }

  // Fin d'un complément de relecture : ses remarques s'ajoutent à celles de la relecture, et les fichiers qu'il a lus
  // ne manquent plus. cparts : les dépôts du complément (avec leur chemin).
  complementDone(task, a, parsed, read, cparts, exists) {
    const r = task.review;
    const comp = r.complement;
    const added = relecture.renumber(relecture.placeFindings(parsed.findings, cparts, exists), r.findings);
    const findings = [...(r.findings || []), ...added];
    const parts = (r.parts || []).map((p) => {
      const cp = cparts.find((x) => x.worktreeId === p.worktreeId);
      if (!cp || !Array.isArray(p.missing)) return p;
      const still = relecture.unread(cp.files || [], read, cp, cparts);
      if (!still) return p;
      const done = new Set((cp.files || []).filter((f) => !still.includes(f)));
      return { ...p, missing: p.missing.filter((f) => !done.has(f)) };
    });
    const left = parts.reduce((n, p) => n + (p.missing?.length || 0), 0);
    task.review = {
      ...r, status: 'done', findings, parts, verdict: relecture.verdictOf(findings), counts: relecture.counts(findings), checks: [...(r.checks || []), ...parsed.checks].slice(0, 12),
      complement: { ...comp, status: 'done', at: Date.now(), added: added.length, summary: parsed.summary, declared: Array.isArray(read) },
    };
    this.save();
    this.emitTask(task);
    const n = comp.count || 0;
    this.emit('toast', { text: `${a.name} a relu ${n > 1 ? `les ${n} fichiers qui manquaient` : 'le fichier qui manquait'} : ${added.length ? `${added.length} remarque${added.length > 1 ? 's' : ''} de plus` : 'rien de plus à signaler'}${left ? ` · ${left} fichier${left > 1 ? 's' : ''} toujours non lu${left > 1 ? 's' : ''}` : ''}.`, world: worldOf(task) });
    this.release(a.id).catch(() => {});
  }

  // Fait relire les fichiers que la dernière relecture n'a pas lus : un inspecteur ne reçoit que leur diff (et leur
  // contenu pour les fichiers nouveaux) ; ses remarques s'ajoutent à la relecture, sans refaire le reste.
  async relectureComplete(taskId) {
    const task = this.taskOrThrow(taskId);
    const r = task.review;
    const key = `review:${task.id}`;
    if (this.reserved.has(key) || this.reviewerOf(task)) throw new Error('Une relecture de cette tâche est déjà en cours.');
    if (r?.status !== 'done') throw new Error('Aucune relecture terminée sur cette tâche.');
    const role = ROLES.has(r.role) ? r.role : 'senior';
    if (this.mode === 'real') this.notBlocked(role);
    if (this.closingTasks.has(task.id)) throw new Error('Cette tâche est en train d’être close.');
    const todo = (r.parts || []).filter((p) => p.missing?.length);
    if (!todo.length) throw new Error('Il ne manque aucun fichier à cette relecture.');
    this.reserved.add(key);
    let home = null;
    try {
      home = path.join(this.relectureRoot(), randomUUID());
      await fs.mkdir(home, { recursive: true });
      // Le complément garde la méthode de la relecture qu'il complète (si son skill est toujours là).
      const methodSkill = r.method ? this.skillsData().list.find((x) => x.world === worldOf(task) && x.id === r.method.id) : null;
      if (methodSkill) await fs.cp(this.skillDir(methodSkill), path.join(home, 'methode'), { recursive: true });
      const used = new Set();
      const parts = [];
      const gone = new Map(); // par worktree : les fichiers qui n'ont plus de changement (plus rien à y relire)
      for (const p of todo) {
        const wt = task.worktrees.find((w) => w.id === p.worktreeId);
        const project = wt && this.data.projects.find((x) => x.id === wt.projectId);
        if (!wt || !project || !existsSync(wt.path)) continue;
        const base = project.base || 'main';
        const asked = p.missing.slice(0, 200);
        const [changes, log, tracked, fresh] = await Promise.all([
          review.changes(wt.path, { base, scope: 'branch' }),
          review.commits(wt.path, { base }).catch(() => ({ commits: [] })),
          review.fullDiff(wt.path, { base, paths: asked }),
          review.untrackedPatch(wt.path, { paths: asked }),
        ]);
        const want = new Set(asked);
        const list = changes.files.filter((f) => want.has(f.path));
        const still = new Set(list.map((f) => f.path));
        gone.set(wt.id, new Set(asked.filter((f) => !still.has(f))));
        if (!list.length) continue;
        const diff = relecture.capDiff(tracked + fresh.text);
        const diffName = relecture.patchName('complement', project.name, used);
        await fs.writeFile(path.join(home, diffName), diff.text);
        parts.push({
          worktreeId: wt.id, projectId: project.id, project: project.name, branch: wt.branch, path: wt.path, diff: diffName, truncated: diff.truncated,
          index: relecture.patchIndex(diff.text), lines: diff.text.split('\n').length, changes: { files: list }, commits: log.commits || [], untracked: list.filter((f) => f.untracked),
          members: this.membersOf(wt.id).map((a) => ({ name: a.name, mission: a.mission, summary: a.summary })),
          rules: (await fs.readFile(this.rulesFile(project.id), 'utf8').catch(() => '')).trim(),
          files: list.map((f) => f.path),
        });
      }
      if (!parts.length) throw new Error('Les fichiers qui manquaient n’ont plus de changement : relance plutôt une relecture complète.');
      const count = parts.reduce((n, p) => n + p.files.length, 0);
      await fs.writeFile(path.join(home, 'dossier.md'), relecture.dossier({ task: task.name, brief: task.brief, preparedAt: Date.now(), parts, others: [], previous: r, complement: { by: r.by, count } }));
      if (this.reviewerOf(task) || !this.data.tasks.includes(task) || this.closingTasks.has(task.id) || task.review !== r) throw new Error('La tâche a changé pendant la préparation : recommence.');
      // Un autre inspecteur que celui de la relecture : un second regard.
      const taken = new Set([...this.data.agents.map((a) => a.name), r.by]);
      const name = relecture.NAMES.find((n) => !taken.has(n)) || `Inspecteur ${this.data.agents.length + 1}`;
      const depth = relecture.DEPTHS[r.depth] ? r.depth : 'rapide';
      const agent = {
        id: randomUUID(), name, kind: 'relecteur', taskId: task.id, worktreeId: null, projectId: parts[0].projectId, slot: null, branch: task.branch || parts[0].branch, worktreePath: home,
        role, autonomy: AUTONOMY.has(r.autonomy) ? r.autonomy : 'auto', chrome: false,
        mission: `Relire ${count > 1 ? `les ${count} fichiers` : 'le fichier'} de la tâche ${task.name} que ${r.by || 'la relecture'} n’a pas lu${count > 1 ? 's' : ''}`,
        state: 'working', action: 'Part du Bureau de contrôle', request: null, requests: [], cost: 0, sessionId: null, look: this.data.agents.length, mode: this.mode,
        createdAt: new Date().toISOString(), turnAt: Date.now(), relecture: { depth, pass: 1, retried: false, reviewId: r.id, complement: true, method: methodSkill ? { id: methodSkill.id, name: methodSkill.name } : null },
      };
      // Un fichier qui n'a plus de changement ne manque plus.
      const reviewParts = r.parts.map((p) => (gone.get(p.worktreeId)?.size ? { ...p, missing: p.missing.filter((f) => !gone.get(p.worktreeId).has(f)) } : p));
      task.review = {
        ...r, status: 'running', agentId: agent.id, parts: reviewParts,
        complement: { agentId: agent.id, by: name, startedAt: Date.now(), status: 'running', count, parts: parts.map((p) => ({ worktreeId: p.worktreeId, projectId: p.projectId, project: p.project, branch: p.branch, diff: p.diff, files: p.files })) },
      };
      this.data.agents.push(agent);
      this.save();
      this.emitTask(task);
      this.emit('agent', { ...this.publicAgent(agent), justRecruited: true });
      this.note(agent, { kind: 'chef', via: 'mission', text: agent.mission });
      this.startSession(agent, { firstPrompt: relecture.firstPrompt({ depth, many: parts.length > 1, complement: count }) })
        .catch((e) => { if (!this.closing) this.onSessionEvent(agent.id, { type: 'error', message: e.message, kind: e.kind || null, checked: e.checked, report: null }); });
      return this.publicAgent(agent);
    } catch (e) {
      if (home && !this.data.agents.some((a) => a.worktreePath === home)) await fs.rm(home, { recursive: true, force: true }).catch(() => {});
      throw e;
    } finally {
      this.reserved.delete(key);
    }
  }

  // Le relecteur est parti (fini, libéré, tâche close) : une relecture inachevée est notée arrêtée (un complément
  // inachevé laisse la relecture qu'il complétait telle quelle), et son dossier de travail est supprimé (claude.exe ne
  // le tient plus).
  async relectureLeft(a, session) {
    const task = this.reviewedBy(a);
    if (task && ['running', 'verifying'].includes(task.review.status)) {
      const comp = task.review.complement;
      task.review = comp?.agentId === a.id && comp.status === 'running'
        ? { ...task.review, status: 'done', complement: { ...comp, status: 'stopped', at: Date.now() } }
        : { ...task.review, status: 'stopped', at: Date.now() };
      this.save();
      this.emitTask(task);
    }
    if (session?.closeAndWait) await session.closeAndWait().catch(() => {});
    if (git.isInside(this.relectureRoot(), a.worktreePath)) await fs.rm(a.worktreePath, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
  }

  relectureTarget(taskId) {
    const task = this.taskOrThrow(taskId);
    const r = task.review;
    if (!r?.findings) throw new Error('Aucune relecture terminée sur cette tâche.');
    return { task, r };
  }
  // Le projet d'une remarque (celui de son dépôt ; à défaut, le premier dépôt relu).
  findingProject(r, f) { return this.data.projects.find((p) => p.id === (f.projectId || r.parts?.[0]?.projectId)) || null; }

  // Le chef écarte une remarque, avec sa raison : elle devient une règle de son projet, relue aux prochaines relectures.
  async relectureDismiss(taskId, findingId, reason = '') {
    const { task, r } = this.relectureTarget(taskId);
    const f = r.findings.find((x) => x.id === findingId);
    if (!f) throw new Error('Cette remarque n’existe plus.');
    if (f.dismissed) return r;
    f.dismissed = { reason: clip(reason, 400), at: Date.now() };
    Object.assign(r, { verdict: relecture.verdictOf(r.findings), counts: relecture.counts(r.findings) });
    const project = this.findingProject(r, f);
    if (project) {
      project.reviewStats = { kept: project.reviewStats?.kept || 0, dismissed: (project.reviewStats?.dismissed || 0) + 1 };
      const file = this.rulesFile(project.id);
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.appendFile(file, `${relecture.ruleLine(f, reason)}\n`).catch((e) => this.emit('toast', `La règle n’a pas pu être notée : ${e.message}`));
    }
    this.save();
    this.emitTask(task);
    return r;
  }

  // Une remarque écartée par erreur revient (la règle déjà notée reste : elle se corrige dans les règles du projet).
  relectureRestore(taskId, findingId) {
    const { task, r } = this.relectureTarget(taskId);
    const f = r.findings.find((x) => x.id === findingId);
    if (!f) throw new Error('Cette remarque n’existe plus.');
    delete f.dismissed;
    Object.assign(r, { verdict: relecture.verdictOf(r.findings), counts: relecture.counts(r.findings) });
    this.save();
    this.emitTask(task);
    return r;
  }

  // Les remarques choisies partent en consigne. to : un membre de la tâche, qui les reçoit toutes ; sinon chaque
  // remarque va aux membres du worktree de son dépôt (une remarque sans dépôt connu, à toute l'équipe), une seule
  // consigne par membre. Un dépôt où personne ne travaille : ses remarques reviennent, pour la mission d'une recrue
  // (missions : [{ worktreeId, project, mission }]).
  async relectureSend(taskId, findingIds = [], { to = null, note = '' } = {}) {
    const { task, r } = this.relectureTarget(taskId);
    const ids = new Set(Array.isArray(findingIds) ? findingIds : []);
    const chosen = r.findings.filter((f) => ids.has(f.id) && !f.dismissed);
    if (!chosen.length) throw new Error('Choisis au moins une remarque à envoyer.');
    const crew = this.data.agents.filter((a) => a.taskId === task.id && a.worktreeId);
    const repos = (r.parts || []).length > 1;
    const groups = [];
    if (to) {
      const a = crew.find((x) => x.id === to);
      if (!a) throw new Error('Ce membre ne travaille plus sur cette tâche.');
      groups.push({ worktreeId: a.worktreeId, members: [a], findings: chosen });
    } else {
      for (const w of task.worktrees) {
        const list = chosen.filter((f) => f.worktreeId === w.id);
        if (list.length) groups.push({ worktreeId: w.id, members: this.membersOf(w.id), findings: list });
      }
      const loose = chosen.filter((f) => !task.worktrees.some((w) => w.id === f.worktreeId));
      if (loose.length) groups.push({ worktreeId: null, members: crew, findings: loose });
    }
    const byMember = new Map();
    const missions = [];
    for (const g of groups) {
      if (!g.members.length) {
        const wid = g.worktreeId || task.worktrees[0]?.id || null;
        const w = task.worktrees.find((x) => x.id === wid);
        missions.push({ worktreeId: wid, project: w ? (this.data.projects.find((p) => p.id === w.projectId)?.name || 'dépôt') : null, mission: relecture.fixText(g.findings, { by: r.by, note, repos }) });
        continue;
      }
      for (const a of g.members) {
        const e = byMember.get(a.id) || { a, findings: [] };
        for (const f of g.findings) if (!e.findings.includes(f)) e.findings.push(f);
        byMember.set(a.id, e);
      }
    }
    const list = [...byMember.values()];
    const results = await Promise.allSettled(list.map(({ a, findings }) => {
      const text = relecture.fixText(findings, { by: r.by, note, repos });
      return this.instruct(a.id, text, { shown: 'Corrige les remarques du relecteur', logText: text });
    }));
    const done = list.filter((_, i) => results[i].status === 'fulfilled');
    if (list.length && !done.length) throw new Error(`Consigne non envoyée : ${results.map((x) => x.reason?.message).filter(Boolean).join(' ; ')}`);
    const now = Date.now();
    const marked = new Set();
    for (const { findings } of done) for (const f of findings) { f.sent = now; marked.add(f); }
    // La pertinence se compte par projet : une remarque sans dépôt connu n'est comptée nulle part.
    for (const f of marked) {
      const p = f.projectId ? this.findingProject(r, f) : null;
      if (p) p.reviewStats = { kept: (p.reviewStats?.kept || 0) + 1, dismissed: p.reviewStats?.dismissed || 0 };
    }
    if (marked.size) {
      this.save();
      this.emitTask(task);
    }
    return { sent: done.map((x) => x.a.name), missions, mission: missions[0]?.mission || null };
  }

  // Le panneau d'une relecture : la dernière (ou celle en cours), ses dépôts (relus, à jour ou non), l'historique, les
  // règles de chaque projet de la tâche.
  async relectureInfo(taskId) {
    const task = this.taskOrThrow(taskId);
    const r = task.review || null;
    const parts = await Promise.all(task.worktrees.map(async (w) => {
      const p = this.data.projects.find((x) => x.id === w.projectId);
      const ch = p && existsSync(w.path) ? await review.changes(w.path, { base: p.base || 'main', scope: 'branch' }).catch(() => null) : null;
      const covered = r?.parts?.find((x) => x.worktreeId === w.id) || null;
      const has = ch ? !!(ch.files.length || ch.commitCount) : null;
      // À jour : relu et inchangé. false : changé depuis, ou du travail jamais relu. null : rien à relire, ou illisible.
      const upToDate = covered ? (ch ? relecture.changesSig(ch) === covered.sig : null) : has ? false : null;
      // Une branche de base introuvable : la relecture refuserait de partir ; le panneau propose d'en choisir une.
      const baseFound = ch ? ch.baseFound : null;
      return {
        worktreeId: w.id, projectId: w.projectId, project: p?.name || 'dépôt', color: p?.color || null, branch: w.branch, changes: ch ? ch.files.length : null, covered: !!covered, upToDate,
        base: p?.base || 'main', baseFound, baseIssue: ch?.baseIssue || null, candidates: baseFound === false ? await review.baseCandidates(w.path).catch(() => []) : [],
      };
    }));
    const seen = new Set();
    const projects = [];
    for (const w of task.worktrees) {
      const p = this.data.projects.find((x) => x.id === w.projectId);
      if (!p || seen.has(p.id)) continue;
      seen.add(p.id);
      projects.push({ id: p.id, name: p.name, color: p.color, reviewBeforeDelivery: !!p.reviewBeforeDelivery, reviewStats: p.reviewStats || { kept: 0, dismissed: 0 }, rules: (await fs.readFile(this.rulesFile(p.id), 'utf8').catch(() => '')).trim() });
    }
    const reviewer = this.reviewerOf(task);
    const projectOf = (wid) => this.data.projects.find((p) => p.id === task.worktrees.find((w) => w.id === wid)?.projectId)?.name || null;
    return {
      taskId: task.id, taskName: task.name, branch: task.branch, color: task.color, parts, projects, review: lightReview(r),
      upToDate: r?.status === 'done' ? (parts.some((p) => p.upToDate === false) ? false : parts.some((p) => p.upToDate) ? true : null) : null,
      reviewer: reviewer ? this.publicAgent(reviewer) : null,
      members: this.data.agents.filter((a) => a.taskId === task.id && a.worktreeId).map((a) => ({ id: a.id, name: a.name, state: a.state, worktreeId: a.worktreeId, project: projectOf(a.worktreeId) })),
      history: (task.reviews || []).slice(-5).reverse(),
      // Les méthodes de relecture de ce monde, pour le formulaire de lancement.
      methods: (({ list, review }) => ({ list: list.map((s) => ({ id: s.id, name: s.name })), default: review }))(this.skillsState({ world: worldOf(task) })),
    };
  }

  // Le Bureau de contrôle : toutes les relectures d'un monde (une ligne par tâche), et par projet ses règles et ce
  // que le chef a fait des remarques (retenues ou écartées).
  async relecturesOverview({ world } = {}) {
    const w = world ? checkWorld(world) : null;
    const rows = this.data.tasks.filter((t) => !w || worldOf(t) === w).map((task) => ({
      taskId: task.id, taskName: task.name, branch: task.branch, color: task.color,
      repos: task.worktrees.map((x) => { const p = this.data.projects.find((y) => y.id === x.projectId); return { name: p?.name || 'dépôt', color: p?.color || null }; }),
      review: relecture.summaryOf(task.review), status: task.review?.status || null, by: task.review?.by || null,
    }));
    const projects = await Promise.all(this.data.projects.filter((p) => !w || worldOf(p) === w).map(async (p) => ({
      id: p.id, name: p.name, color: p.color, reviewBeforeDelivery: !!p.reviewBeforeDelivery, stats: p.reviewStats || { kept: 0, dismissed: 0 },
      rules: (await fs.readFile(this.rulesFile(p.id), 'utf8').catch(() => '')).trim(),
    })));
    return { rows, projects };
  }

  // ---------- Le support : le Commissariat et ses tickets Jira ----------
  // Le Bureau lit Jira (jamais les agents) : la liste des tickets d'un filtre JQL, et le détail d'un ticket. Il n'y
  // écrit qu'une chose, à la demande du chef : le changement de statut (« Passer à… »). Les commentaires restent à la
  // main. Avant qu'un enquêteur analyse un ticket, le Bureau en masque les données personnelles (masque.js) : l'agent
  // ne lit que la version masquée, le chef voit les vraies valeurs. Aucune copie en clair des tickets n'est gardée sur
  // le disque : seuls l'état de chaque ticket au Bureau, l'analyse (masquée) et la note du chef le sont.
  // data.support : { config: { site, email, jql, projectIds, pollMinutes, patterns, maskFields, keepReporter, demo },
  // tickets: { CLÉ: { state, analysis, by, at, taskId, cost, note } }, seenAt }. Le jeton : support-secret.json.
  supportData() { return (this.data.support ||= { config: null, tickets: {}, seenAt: 0 }); }
  secretFile() { return path.join(path.dirname(this.file), 'support-secret.json'); }
  supportLocal(key) { const t = this.supportData().tickets; return (t[key] ||= { state: 'nouveau' }); }
  checkKey(key) { const k = String(key || '').trim(); if (!TICKET_KEY.test(k)) throw new Error('Clé de ticket invalide.'); return k; }

  async readToken() {
    const raw = JSON.parse(await fs.readFile(this.secretFile(), 'utf8').catch(() => 'null'));
    if (!raw?.token) return null;
    if (raw.plain) return raw.token;
    if (!this.secrets?.available) throw new Error('Le coffre du système est indisponible : le jeton Jira ne peut pas être relu. Indique-le à nouveau.');
    return this.secrets.decrypt(raw.token);
  }
  async writeToken(token) {
    const safe = !!this.secrets?.available;
    const body = safe ? { v: 1, token: this.secrets.encrypt(token) } : { v: 1, plain: true, token };
    await fs.mkdir(path.dirname(this.secretFile()), { recursive: true });
    await fs.writeFile(this.secretFile(), JSON.stringify(body));
    return safe;
  }

  // Le client Jira (gardé tant que la configuration ne change pas), ou celui des tickets d'exemple.
  async supportClient() {
    const c = this.supportData().config;
    if (!c) throw new Error('Le Commissariat n’est pas encore branché sur Jira.');
    if (c.demo) return (this.jira ||= demoClient());
    if (this.jira) return this.jira;
    const token = await this.readToken();
    if (!token) throw new Error('Le jeton d’API Jira manque : indique-le dans les réglages du Commissariat.');
    this.jira = createJiraClient({ site: c.site, email: c.email, token, ...(this.jiraFetch ? { fetchImpl: this.jiraFetch } : {}) });
    return this.jira;
  }

  // L'état du support pour l'interface (jamais le jeton).
  supportState() {
    const d = this.supportData(), c = d.config;
    return {
      configured: !!c, demo: !!c?.demo, site: c?.site || '', email: c?.email || '', jql: c?.jql || '', projectIds: c?.projectIds || [], pollMinutes: c?.pollMinutes || 3,
      patterns: c?.patterns || [], maskFields: c?.maskFields || [], keepReporter: c?.keepReporter === true, plainSecret: !!c && !c.demo && !this.secrets?.available,
      fresh: this.supportFresh?.fresh || 0, urgent: this.supportFresh?.urgent || 0, lastPoll: this.supportFresh?.at || null, error: this.supportFresh?.error || null,
      account: c?.account || null, window: c?.window ? support.cleanWindow(c.window) : null, exclusions: c?.exclusions || [],
      // Le coffre du système est-il là (le jeton sera chiffré) ? Sinon, le panneau prévient qu'il serait gardé en clair.
      vault: !!this.secrets?.available,
    };
  }

  // Les tickets à ne pas récupérer (des textes du résumé, comme « ALERTE - CPU ») : changés sans retester la connexion.
  supportExclusions(list) {
    const c = this.supportData().config;
    if (!c) throw new Error('Le Commissariat n’est pas encore branché sur Jira.');
    c.exclusions = support.cleanExclusions(list);
    this.save();
    this.supportPoll().catch(() => {});
    return this.supportState();
  }

  // Brancher (ou rebrancher) le Commissariat : adresse du site, e-mail et jeton d'API, filtre JQL de base, dépôts que
  // les enquêteurs peuvent lire, règles de masquage. La connexion est essayée avant d'enregistrer quoi que ce soit.
  // demo : les tickets d'exemple (inventés), pour essayer sans Jira.
  // window : une permanence chaque semaine ({ startDay, startTime, endDay, endTime }) ; null : aucune (la console
  // s'ouvre sur les 7 derniers jours) ; absente : celle d'avant, s'il y en avait une.
  // exclusions : les tickets à ne pas récupérer, par un texte de leur résumé (« ALERTE - CPU »).
  // keepReporter : le demandeur Jira est un collègue (il transmet le mail du client) : son nom n'est pas masqué. Par
  // défaut, il l'est : dans bien des Jira, le demandeur est le client lui-même.
  async supportSetup({ site, email, token, jql, projectIds = [], pollMinutes = 3, patterns = [], maskFields = [], keepReporter = false, demo = false, window: win, exclusions } = {}) {
    const ids = (Array.isArray(projectIds) ? projectIds : []).map(String).filter((id) => this.data.projects.some((p) => p.id === id && worldOf(p) === 'surface'));
    const rules = {
      patterns: (Array.isArray(patterns) ? patterns : []).slice(0, 30).map((p) => ({ label: clip(p?.label, 30), regex: clip(p?.regex, 300) })).filter((p) => p.label && p.regex),
      maskFields: (Array.isArray(maskFields) ? maskFields : []).map((x) => clip(x, 80)).filter(Boolean).slice(0, 20),
      keepReporter: keepReporter === true,
    };
    for (const p of rules.patterns) { try { new RegExp(p.regex, 'gi'); } catch { throw new Error(`Le motif « ${p.label} » n’est pas une expression régulière valide.`); } }
    const poll = Math.min(60, Math.max(1, Math.round(Number(pollMinutes) || 3)));
    const base = String(jql || '').trim() || (demo ? 'project = SUP' : '');
    if (!base) throw new Error('Indique le filtre JQL des tickets à suivre (par exemple : project = SUP).');
    let config, account = null, client;
    if (demo) {
      client = demoClient();
      config = { demo: true, site: 'https://jira.example.com', email: '', jql: base };
    } else {
      const origin = normalizeSite(site);
      const user = String(email || '').trim();
      if (!user) throw new Error('Indique l’adresse e-mail de ton compte Atlassian.');
      const secret = String(token || '').trim() || (this.supportData().config?.site === origin ? await this.readToken().catch(() => null) : null);
      if (!secret) throw new Error('Indique ton jeton d’API Atlassian.');
      client = createJiraClient({ site: origin, email: user, token: secret, ...(this.jiraFetch ? { fetchImpl: this.jiraFetch } : {}) });
      const me = await client.myself();
      account = me.displayName || user;
      // La requête essayée porte aussi les exclusions : une phrase que Jira refuserait se voit dès le branchement.
      const ex = support.cleanExclusions(exclusions === undefined ? this.supportData().config?.exclusions : exclusions);
      await client.search({ jql: periodJql(base, { period: '7d', exclude: ex }), fields: ['summary'], maxResults: 1 });
      config = { demo: false, site: origin, email: user, jql: base };
      if (String(token || '').trim()) await this.writeToken(secret);
    }
    const prev = this.supportData().config;
    this.supportData().config = {
      ...config, projectIds: ids, pollMinutes: poll, ...rules, account,
      window: win === null ? null : win ? support.cleanWindow(win) : prev?.window ? support.cleanWindow(prev.window) : null,
      exclusions: support.cleanExclusions(exclusions === undefined ? prev?.exclusions : exclusions),
    };
    this.jira = client;
    this.save();
    this.supportStart();
    return this.supportState();
  }

  // Débrancher : la configuration et le jeton partent ; l'état des tickets au Bureau reste (il ne contient rien de personnel).
  async supportForget() {
    this.supportData().config = null;
    this.jira = null;
    clearInterval(this.supportTimer);
    this.supportFresh = null;
    await fs.rm(this.secretFile(), { force: true });
    this.save();
    this.emit('support', this.supportState());
    return this.supportState();
  }

  // Le relevé régulier : combien de tickets sont arrivés depuis la dernière visite du chef, et combien sont urgents.
  supportStart() {
    clearInterval(this.supportTimer);
    const c = this.supportData().config;
    if (!c || this.closing) return;
    const run = () => this.supportPoll().catch(() => {});
    run();
    this.supportTimer = setInterval(run, (c.pollMinutes || 3) * 60000);
    this.supportTimer.unref?.();
  }
  async supportPoll() {
    const d = this.supportData();
    if (!d.config) return null;
    try {
      const client = await this.supportClient();
      const ex = d.config.exclusions || [];
      const raw = await client.searchAll({ jql: periodJql(d.config.jql, { period: '7d', exclude: ex }), fields: ['summary', 'created', 'priority', 'status'], max: 100 });
      // Les tickets exclus (alertes automatiques…) ne comptent jamais dans les nouveaux.
      const list = raw.map((r) => normalizeIssue(r, client.site || d.config.site)).filter((x) => !support.excludedBy(x.summary, ex));
      const fresh = list.filter((x) => x.created > (d.seenAt || 0));
      this.supportFresh = { fresh: fresh.length, urgent: fresh.filter((x) => x.priority?.urgent).length, at: Date.now(), error: null };
    } catch (e) {
      this.supportFresh = { ...(this.supportFresh || {}), at: Date.now(), error: e.message };
    }
    this.emit('support', this.supportState());
    return this.supportState();
  }
  // Le chef a regardé la liste : ce qui est arrivé jusqu'ici n'est plus nouveau.
  supportSeen() {
    this.supportData().seenAt = Date.now();
    this.supportFresh = { ...(this.supportFresh || {}), fresh: 0, urgent: 0 };
    this.save();
    this.emit('support', this.supportState());
    return true;
  }

  // Ce que le Bureau sait d'un ticket (sans rien de personnel) : son état, l'analyse, la tâche née du ticket.
  supportLocalView(key) {
    const l = this.supportData().tickets[key];
    if (!l) return { state: 'nouveau' };
    const busy = this.data.agents.find((a) => a.kind === 'enqueteur' && a.ticket === key);
    return { state: busy ? 'analyse' : l.state || 'nouveau', recommandation: l.analysis?.recommandation || null, nature: l.analysis?.nature || null, taskId: l.taskId || null, cost: l.cost || 0, note: l.note || '', at: l.at || null, agentId: busy?.id || null };
  }

  // La liste des tickets : le filtre de base, une période, les tickets ouverts seulement, un texte cherché dans Jira.
  // period 'window' : la permanence de la semaine (offset 0 : la dernière commencée ; -1 : celle d'avant…), s'il y en
  // a une ; sinon, les 7 derniers jours.
  async supportTickets({ period = '7d', from, to, open = false, text = '', offset = 0 } = {}) {
    const d = this.supportData();
    if (period === 'window' && !d.config?.window) period = '7d';
    const client = await this.supportClient();
    const site = client.site || d.config.site;
    const range = period === 'window' ? support.windowRange(d.config.window, Date.now(), offset) : null;
    const exclude = d.config.exclusions || [];
    const jql = periodJql(d.config.jql, range ? { period: 'window', start: range.jqlStart, end: range.jqlEnd, open, text, exclude } : { period, from, to, open, text, exclude });
    const raw = await client.searchAll({ jql, fields: ['summary', 'status', 'priority', 'created', 'updated', 'reporter', 'assignee', 'issuetype', 'components', 'labels'], max: 300 });
    const auto = /(absent|absence|out of office|r[ée]ponse automatique|automatic reply|auto(matic)?[- ]?reply|accus[ée] de r[ée]ception|undeliverable|non distribu)/i;
    // Jira a déjà écarté les exclusions ; le Bureau revérifie (sa recherche de phrase peut être approximative).
    let hidden = 0;
    const kept = raw.filter((r) => { const out = support.excludedBy(r?.fields?.summary, exclude); if (out) hidden++; return !out; });
    const tickets = kept.map((r) => {
      const x = normalizeIssue(r, site);
      return {
        key: x.key, url: x.url, summary: x.summary, status: x.status, priority: x.priority, type: x.type, created: x.created, updated: x.updated,
        reporter: x.reporter?.name || null, assignee: x.assignee, components: x.components, auto: auto.test(x.summary || ''), fresh: x.created > (d.seenAt || 0),
        local: this.supportLocalView(x.key),
      };
    });
    return { tickets, hidden, site, seenAt: d.seenAt || 0, state: this.supportState(), range: range ? { start: range.start, end: range.end, ongoing: range.ongoing, offset: Math.min(0, Math.trunc(Number(offset) || 0)) } : null, jql };
  }

  // Le ticket masqué (ce que lirait l'enquêteur), à partir du ticket Jira. extra : passages masqués à la main par le
  // chef (gardés en mémoire seulement, ils contiennent des données personnelles).
  maskedTicket(issue, extra) {
    const c = this.supportData().config || {};
    return maskTicket({ summary: issue.summary, description: issue.description, comments: issue.comments, reporter: issue.reporter, fields: issue.fields || {} },
      { patterns: c.patterns || [], maskFields: c.maskFields || [], keepReporter: c.keepReporter !== false, extra });
  }

  // Le détail d'un ticket pour la console : le ticket en clair (pour le chef seulement), ce qui partirait chez Claude
  // (masqué, repères surlignés), et l'analyse de l'enquêteur avec les vraies valeurs remises.
  async supportTicket(key, { extra } = {}) {
    key = this.checkKey(key);
    const client = await this.supportClient();
    const issue = normalizeIssue(await client.issue(key), client.site || this.supportData().config.site);
    this.supportExtra ||= new Map();
    if (Array.isArray(extra)) this.supportExtra.set(key, extra.map((x) => String(x).trim()).filter((x) => x.length >= 2).slice(0, 40));
    const masked = this.maskedTicket(issue, this.supportExtra.get(key) || []);
    const l = this.supportData().tickets[key] || {};
    const reveal = (v) => (typeof v === 'string' ? unmask(v, masked.items) : Array.isArray(v) ? v.map(reveal) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, reveal(x)])) : v);
    const kinds = {};
    for (const it of masked.items) kinds[it.kind] = (kinds[it.kind] || 0) + 1;
    return {
      ticket: issue, local: this.supportLocalView(key), extra: this.supportExtra.get(key) || [],
      masked: { text: masked.text, spans: masked.spans, kinds, dropped: masked.dropped, sender: !!masked.sender },
      analysis: l.analysis ? reveal(l.analysis) : null, analyzedAt: l.at || null, by: l.by || null,
      projects: (this.supportData().config?.projectIds || []).map((id) => this.data.projects.find((p) => p.id === id)).filter(Boolean).map((p) => ({ id: p.id, name: p.name })),
    };
  }

  // Une pièce jointe du ticket, pour la regarder dans la console (images seulement, 5 Mo au plus).
  async supportAttachment(key, id) {
    key = this.checkKey(key);
    const client = await this.supportClient();
    const issue = normalizeIssue(await client.issue(key, { fields: ['attachment'] }), client.site || '');
    const att = issue.attachments.find((a) => String(a.id) === String(id));
    if (!att) throw new Error('Cette pièce jointe n’appartient pas à ce ticket.');
    if (!att.image) throw new Error('Seules les images s’affichent ici : ouvre le ticket dans Jira pour les autres pièces jointes.');
    const file = await client.attachment(att.id);
    return { name: att.name, type: file.type, data: file.base64 };
  }

  // L'enquête : un enquêteur (kind 'enqueteur') analyse le ticket masqué, en lecture seule sur les dépôts choisis.
  // images : identifiants de captures du ticket que le chef a regardées et accepte d'envoyer.
  async supportAnalyze(key, { projectIds, role = 'poly', autonomy = 'auto', images = [] } = {}) {
    key = this.checkKey(key);
    if (this.mode === 'real') this.notBlocked(role);
    if (this.data.agents.some((a) => a.kind === 'enqueteur' && a.ticket === key)) throw new Error('Un enquêteur analyse déjà ce ticket.');
    const used = new Set(this.data.agents.filter((a) => a.kind === 'enqueteur').map((a) => a.slot));
    const slot = [...Array(4).keys()].find((s) => !used.has(s) && !this.reserved.has(`support:slot:${s}`));
    if (slot === undefined) throw new Error('Les quatre bureaux d’enquêteurs sont occupés : attends qu’une analyse se termine.');
    const keyRes = `support:slot:${slot}`;
    this.reserved.add(keyRes);
    let home = null;
    try {
      const client = await this.supportClient();
      const site = client.site || this.supportData().config.site;
      const issue = normalizeIssue(await client.issue(key), site);
      const masked = this.maskedTicket(issue, this.supportExtra?.get(key) || []);
      const ids = (Array.isArray(projectIds) && projectIds.length ? projectIds : this.supportData().config.projectIds || []).map(String);
      const repos = ids.map((id) => this.data.projects.find((p) => p.id === id && worldOf(p) === 'surface')).filter(Boolean);
      // Les tickets voisins (résumés masqués) : de quoi repérer un doublon.
      const ex = this.supportData().config.exclusions || [];
      const recent = await client.searchAll({ jql: periodJql(this.supportData().config.jql, { period: '30d', exclude: ex }), fields: ['summary', 'created', 'status'], max: 40 }).catch(() => []);
      const related = recent.map((r) => normalizeIssue(r, site)).filter((x) => x.key !== key && !support.excludedBy(x.summary, ex)).map((x) => ({ key: x.key, created: x.created, status: x.status?.name, summary: maskText(x.summary || '', { patterns: this.supportData().config.patterns || [] }).text }));
      const id = randomUUID();
      home = path.join(path.dirname(this.file), 'enquetes', `${key}-${id.slice(0, 8)}`);
      await fs.mkdir(home, { recursive: true });
      await fs.writeFile(path.join(home, 'ticket.md'), support.ticketDoc({ key, type: issue.type, status: issue.status?.name, priority: issue.priority?.name, created: issue.created, text: masked.text, attachments: issue.attachments, related }));
      // Les captures choisies par le chef : copiées avec le ticket et montrées à l'enquêteur.
      let att = null;
      const wanted = issue.attachments.filter((a) => a.image && (images || []).map(String).includes(String(a.id))).slice(0, 4);
      if (wanted.length) {
        const items = [];
        for (const a of wanted) { const file = await client.attachment(a.id); items.push({ name: a.name, data: file.base64, inline: { data: file.base64 } }); }
        att = await saveAttachments(path.join(home, 'captures'), readAttachments(items));
      }
      if (this.data.agents.some((a) => a.kind === 'enqueteur' && a.ticket === key)) throw new Error('Un enquêteur analyse déjà ce ticket.');
      const taken = new Set(this.data.agents.map((a) => a.name));
      const name = support.NAMES.find((n) => !taken.has(n)) || `Enquêteur ${slot + 1}`;
      const agent = {
        id: randomUUID(), name, kind: 'enqueteur', ticket: key, taskId: null, worktreeId: null, projectId: repos[0]?.id || null, slot, branch: null, worktreePath: home,
        readRoots: repos.map((p) => p.path), role: ROLES.has(role) ? role : 'poly', autonomy: AUTONOMY.has(autonomy) ? autonomy : 'auto', chrome: false,
        mission: `Analyser le ticket ${key}`, state: 'working', action: 'Ouvre le dossier du ticket', request: null, requests: [], cost: 0, sessionId: null,
        look: this.data.agents.length, mode: this.mode, createdAt: new Date().toISOString(), turnAt: Date.now(), enquete: { retried: false, repos: repos.map((p) => ({ name: p.name, path: p.path, base: p.base || 'main' })) },
      };
      Object.assign(this.supportLocal(key), { state: 'analyse', agentId: agent.id });
      this.data.agents.push(agent);
      this.save();
      this.emit('agent', { ...this.publicAgent(agent), justRecruited: true });
      const n = masked.items.length;
      this.note(agent, { kind: 'chef', via: 'mission', text: `${agent.mission}. Il ne lit que le ticket masqué : ${n ? `${n} donnée${n > 1 ? 's' : ''} personnelle${n > 1 ? 's' : ''} remplacée${n > 1 ? 's' : ''} par des repères` : 'aucune donnée personnelle repérée'}.`, files: att?.files?.map((x) => x.name) || [] });
      this.startSession(agent, { firstPrompt: messageWith(support.firstPrompt(), att), files: att?.files })
        .catch((e) => { if (!this.closing) this.onSessionEvent(agent.id, { type: 'error', message: e.message, kind: e.kind || null, checked: e.checked, report: null }); });
      return { ...this.publicAgent(agent), masked: masked.items.length };
    } catch (e) {
      if (home) await fs.rm(home, { recursive: true, force: true }).catch(() => {});
      throw e;
    } finally {
      this.reserved.delete(keyRes);
    }
  }

  // Ce que l'enquêteur sait de son dossier (prompt système) : le ticket, son dossier, les dépôts qu'il lit.
  supportContext(agent) { return { key: agent.ticket, home: agent.worktreePath, repos: agent.enquete?.repos || [] }; }
  supportCost(key, delta) { const l = this.supportData().tickets[key]; if (l) l.cost = Math.round(((l.cost || 0) + delta) * 10000) / 10000; }

  // Fin d'un tour de l'enquêteur : son analyse (masquée) est gardée, puis il quitte son bureau. Analyse illisible : on
  // la lui redemande une fois, puis il reste à son bureau (le chef lit son compte rendu dans sa fiche).
  async supportTurn(a, report) {
    if (!this.data.agents.includes(a)) return;
    const parsed = support.parseAnalysis(report);
    if (!parsed) {
      if (!a.enquete?.retried) {
        a.enquete = { ...(a.enquete || {}), retried: true };
        this.save();
        await this.instruct(a.id, support.RETRY_PROMPT, { via: 'bureau', shown: 'Redonne son analyse au format demandé', logText: 'Le Bureau lui redemande son analyse, au format prévu.' }).catch(() => {});
        return;
      }
      Object.assign(this.supportLocal(a.ticket), { state: 'nouveau', unparsed: clip(report, 6000) });
      this.save();
      this.emit('support', this.supportState());
      this.emit('toast', `${a.name} a fini, mais son analyse du ticket ${a.ticket} est illisible : lis son compte rendu dans sa fiche.`);
      return;
    }
    Object.assign(this.supportLocal(a.ticket), { state: 'analyse_ok', analysis: parsed, at: Date.now(), by: a.name, agentId: null, unparsed: null });
    this.save();
    this.emit('support', this.supportState());
    this.emit('toast', `${a.name} a analysé le ticket ${a.ticket} : ${support.DECISION_LABELS[parsed.recommandation].toLowerCase()} recommandé.`);
    this.release(a.id).catch(() => {});
  }

  // L'enquêteur est parti (fini ou libéré) : une analyse inachevée remet le ticket à « non analysé » ; son dossier part.
  async supportLeft(a, session) {
    const l = this.supportData().tickets[a.ticket];
    if (l?.state === 'analyse' && l.agentId === a.id) Object.assign(l, { state: l.analysis ? 'analyse_ok' : 'nouveau', agentId: null });
    this.save();
    this.emit('support', this.supportState());
    if (session?.closeAndWait) await session.closeAndWait().catch(() => {});
    if (git.isInside(path.join(path.dirname(this.file), 'enquetes'), a.worktreePath)) await fs.rm(a.worktreePath, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
  }

  // La décision du chef : un dev (la tâche est liée au ticket), un déblocage manuel, rien à faire, ou réglé.
  supportDecide(key, { decision, note, taskId } = {}) {
    key = this.checkKey(key);
    const states = { dev: 'dev', manuel: 'manuel', rien: 'rien', regle: 'regle', nouveau: 'nouveau' };
    if (!states[decision]) throw new Error('Décision inconnue.');
    const l = this.supportLocal(key);
    Object.assign(l, { state: states[decision], decidedAt: Date.now() });
    if (typeof note === 'string') l.note = clip(note, 2000);
    if (taskId && this.data.tasks.some((t) => t.id === taskId)) l.taskId = taskId;
    this.save();
    this.emit('support', this.supportState());
    return this.supportLocalView(key);
  }

  // La note du chef sur un ticket (ce qu'il a fait, à qui il a répondu) : gardée au Bureau, rien ne part dans Jira.
  supportNote(key, note) {
    key = this.checkKey(key);
    this.supportLocal(key).note = clip(note, 2000);
    this.save();
    return true;
  }

  // Ce qu'il faut pour ouvrir la tâche de dev d'un ticket : nom, branche, brief (ticket et analyse masqués : les
  // membres ne voient pas non plus les données du client), dépôts proposés.
  async supportDevPrefill(key) {
    key = this.checkKey(key);
    const client = await this.supportClient();
    const issue = normalizeIssue(await client.issue(key), client.site || this.supportData().config.site);
    const masked = this.maskedTicket(issue, this.supportExtra?.get(key) || []);
    const a = this.supportData().tickets[key]?.analysis || null;
    const repoName = a?.dev?.depot && this.data.projects.find((p) => p.name.toLowerCase() === a.dev.depot.toLowerCase() && worldOf(p) === 'surface');
    return {
      name: clip(`${key} · ${a?.dev?.titre || masked.summary || ''}`, 80), branch: support.branchFor(key, a?.dev?.titre || masked.summary),
      brief: support.devBrief({ key, summary: masked.summary, analysis: a, ticketText: masked.text }),
      projectIds: repoName ? [repoName.id] : (this.supportData().config?.projectIds || []).slice(0, 1), ticket: { key, url: issue.url },
    };
  }

  // Les statuts que le workflow permet depuis le statut actuel ; simple : sans champ obligatoire à remplir.
  async supportTransitions(key) {
    key = this.checkKey(key);
    const client = await this.supportClient();
    return transitionChoices(await client.transitions(key));
  }
  // Le seul envoi vers Jira : le changement de statut, demandé par le chef. Un statut qui exige des champs se change
  // dans Jira.
  async supportTransition(key, id) {
    key = this.checkKey(key);
    const client = await this.supportClient();
    const choice = transitionChoices(await client.transitions(key)).find((t) => String(t.id) === String(id));
    if (!choice) throw new Error('Ce changement de statut n’est plus possible pour ce ticket : la liste a changé.');
    if (!choice.simple) throw new Error(`Passer à « ${choice.to || choice.name} » demande de remplir ${choice.required.join(', ')} : fais-le dans Jira.`);
    await client.transition(key, choice.id);
    const issue = normalizeIssue(await client.issue(key, { fields: ['status'] }), client.site || '');
    return { status: issue.status };
  }

  // Relire avant chaque livraison de ce dépôt : la livraison le rappelle tant que la relecture n'est pas à jour.
  setReviewBeforeDelivery(projectId, on) {
    const p = this.projectOrThrow(projectId);
    p.reviewBeforeDelivery = !!on;
    this.save();
    this.emit('project', this.publicProject(p));
    return !!on;
  }

  // Corrige la branche de base d'un projet (celle d'où partent les tâches, et vers laquelle on livre) : elle doit
  // exister dans le dépôt, en local ou sur origin.
  async setProjectBase(projectId, base) {
    const p = this.projectOrThrow(projectId);
    base = String(base || '').trim().replace(/^origin\//, '');
    if (!(await git.isValidBranchName(base))) throw new Error('Nom de branche invalide.');
    const wanted = [`refs/heads/${base}`, `refs/remotes/origin/${base}`];
    const out = await git.git(p.path, ['for-each-ref', '--format=%(refname)', ...wanted]).catch(() => '');
    const found = new Set(String(out).split('\n').map((l) => l.trim()));
    if (!wanted.some((r) => found.has(r))) throw new Error(`La branche ${base} n’existe pas dans ${p.name} (ni en local, ni sur origin).`);
    p.base = base;
    this.save();
    this.emit('project', this.publicProject(p));
    return base;
  }

  // Consigne envoyée à tous les membres de la tâche (un changement de contrat d'API, une décision commune),
  // avec ses pièces jointes éventuelles : copiées une seule fois, lisibles par toute l'équipe.
  async talkTask(taskId, text, files) {
    const task = this.taskOrThrow(taskId);
    text = String(text || '').trim();
    const items = readAttachments(files);
    if (!text && !items.length) throw new Error('Écris une consigne.');
    const members = this.data.agents.filter((a) => a.taskId === taskId);
    if (!members.length) throw new Error('Personne ne travaille sur cette tâche pour l’instant.');
    const att = items.length ? await saveAttachments(this.attachRoot(taskId), items) : null;
    const message = `Message du chef à toute l’équipe de la tâche « ${task.name} » :\n\n${text || 'Regarde les pièces jointes ci-dessous.'}`;
    const shown = `Lit le message à toute l’équipe : « ${(text || att.files.map((f) => f.name).join(', ')).slice(0, 50)} »${attachLabel(att)}`;
    const results = await Promise.allSettled(members.map((a) => this.instruct(a.id, message, { shown, saved: att, via: 'equipe', logText: text })));
    const sent = [], failed = [];
    results.forEach((r, i) => (r.status === 'fulfilled' ? sent.push(members[i].name) : failed.push({ name: members[i].name, error: r.reason?.message || String(r.reason) })));
    if (!sent.length) throw new Error(`Consigne non envoyée : ${failed.map((f) => `${f.name} (${f.error})`).join(', ')}`);
    return { sent, failed };
  }

  freeSlot(taskId, wanted) {
    const taken = (s) => this.reserved.has(`task:${taskId}:slot:${s}`) || this.data.agents.some((a) => a.taskId === taskId && a.slot === s);
    if (Number.isInteger(wanted) && wanted >= 0 && wanted < DESKS_PER_TASK && !taken(wanted)) return wanted;
    return [...Array(DESKS_PER_TASK).keys()].find((s) => !taken(s));
  }

  // Le bureau du référent, s'il est libre.
  freeLead(taskId) {
    const taken = this.reserved.has(`task:${taskId}:slot:${LEAD_SLOT}`) || this.data.agents.some((a) => a.taskId === taskId && a.slot === LEAD_SLOT);
    return taken ? undefined : LEAD_SLOT;
  }

  // Un membre rejoint une tâche et travaille dans l'un de ses worktrees, éventuellement avec d'autres membres.
  // projectId (sans worktreeId) : le dépôt est ajouté à la tâche, avec son worktree, avant l'arrivée du membre.
  // files : pièces jointes de la mission (maquette, cahier des charges…), vérifiées avant toute création.
  // chrome : accès au navigateur du chef (Claude in Chrome). referent : le référent de la tâche, à son bureau à part,
  // qui recrute et coordonne lui-même des membres. lead : le référent qui fait ce recrutement (voir teamRecruit) ;
  // sa recrue n'est jamais référente, et son autonomie ne dépasse pas la sienne.
  async recruit({ taskId, worktreeId, projectId, mission, role = 'poly', autonomy = 'ask', chrome = false, referent = false, slot, files } = {}, { lead = null } = {}) {
    if (this.mode === 'real') this.notBlocked(role);
    const task = this.taskOrThrow(taskId);
    referent = referent === true && !lead;
    if (lead) autonomy = capAutonomy(autonomy, lead.autonomy);
    mission = String(mission || '').trim();
    if (!mission) throw new Error('Décris la mission du nouveau membre.');
    const items = readAttachments(files);
    let att = null;
    if (this.closingTasks.has(taskId)) throw new Error('Cette tâche est en train d’être close.');
    // Le référent n'a pas de worktree : il supervise toute la tâche depuis son propre dossier (leadHome).
    let wt = referent ? null : worktreeId ? task.worktrees.find((w) => w.id === worktreeId) : task.worktrees.find((w) => w.projectId === projectId);
    if (!referent) {
      if (worktreeId && !wt) throw new Error('Ce worktree ne fait plus partie de la tâche.');
      if (!wt && !projectId) throw new Error('Choisis le dépôt sur lequel le membre va travailler.');
      if (!wt && worldOf(this.projectOrThrow(projectId)) !== worldOf(task)) throw new Error('Ce projet n’est pas branché ici.');
    }
    // Poste et nom sont réservés avant la création éventuelle du worktree : deux recrutements simultanés ne se marchent pas dessus.
    const desk = referent ? this.freeLead(taskId) : this.freeSlot(taskId, slot);
    if (desk === undefined) {
      const now = this.data.agents.find((a) => a.taskId === taskId && a.slot === LEAD_SLOT);
      throw new Error(referent ? `Cette tâche a déjà un référent${now ? ` : ${now.name}` : ''}.` : 'Aucun poste libre dans cette tâche.');
    }
    const used = new Set([...this.data.agents.map((a) => a.name), ...[...this.reserved].filter((k) => k.startsWith('name:')).map((k) => k.slice(5))]);
    const name = NAMES.find((n) => !used.has(n)) || `Membre ${this.data.agents.length + 1}`;
    const keys = [`task:${taskId}:slot:${desk}`, `name:${name}`];
    keys.forEach((k) => this.reserved.add(k));
    let wtNotes = [];
    try {
      if (referent) {
        if (!this.data.tasks.includes(task) || this.closingTasks.has(taskId)) throw new Error('La tâche a changé pendant le recrutement : recommence.');
        await fs.mkdir(this.leadHome(taskId), { recursive: true });
      } else {
        if (!wt) { wt = await this.addTaskWorktree(taskId, projectId); wtNotes = wt.notes || []; }
        wt = task.worktrees.find((w) => w.id === wt.id);
        if (!wt || !this.data.tasks.includes(task) || this.closingTasks.has(taskId)) throw new Error('La tâche a changé pendant le recrutement : recommence.');
        if (this.closingProjects.has(wt.projectId)) throw new Error('Le projet de ce worktree est en train d’être débranché.');
        if (this.releasing.has(`wt:${wt.id}`)) throw new Error('Ce worktree est en cours de retrait de la tâche.');
        if (this.delivering.has(wt.id)) throw new Error('Une livraison de ce worktree est en cours : attends qu’elle soit terminée pour y recruter.');
      }
      // Copiées pendant que le poste est encore réservé : la tâche ne peut pas être close entre-temps.
      if (items.length) att = await saveAttachments(this.attachRoot(taskId), items);
    } finally {
      keys.forEach((k) => this.reserved.delete(k));
    }
    const agent = {
      id: randomUUID(), name, taskId, worktreeId: wt?.id ?? null, projectId: wt?.projectId ?? null, slot: desk, branch: wt?.branch ?? null, worktreePath: wt ? wt.path : this.leadHome(taskId),
      role: ROLES.has(role) ? role : 'poly', autonomy: AUTONOMY.has(autonomy) ? autonomy : 'ask', chrome: chrome === true,
      ...(referent ? { referent: true } : {}), ...(lead ? { leadId: lead.id } : {}),
      mission, state: 'working', action: 'Rejoint son poste', request: null, requests: [],
      cost: 0, sessionId: null, look: this.data.agents.length, mode: this.mode, createdAt: new Date().toISOString(),
    };
    // Limite atteinte pendant la création du poste : le membre s'installe sans commencer (la mission attend la reprise).
    // Ses pièces jointes lui seront signalées avec sa première consigne.
    if (this.mode === 'real' && this.blockFor(agent.role)) Object.assign(agent, { state: 'idle', action: LIMIT_LABEL, pausedFor: LIMIT_LABEL, ...(att ? { unsentFiles: att.files } : {}) });
    else agent.turnAt = Date.now();
    this.data.agents.push(agent);
    this.save();
    this.emit('agent', { ...this.publicAgent(agent), justRecruited: true });
    this.note(agent, { kind: 'chef', via: 'mission', text: mission, files: fileNames(att), ...(lead ? { from: lead.name } : {}) });
    // Son worktree vient d'être créé depuis une copie principale qui n'a pas pu être mise à jour : on le dit dans son fil.
    for (const n of wtNotes) this.note(agent, { kind: 'info', text: `Worktree de ${this.data.projects.find((p) => p.id === agent.projectId)?.name || 'son dépôt'} : ${n}.` });
    if (agent.state === 'idle') this.note(agent, { kind: 'info', text: `${LIMIT_LABEL} : la mission commencera à la reprise.` });
    if (agent.state === 'idle') return this.publicAgent(agent);
    const start = referent
      ? 'Tu es le référent de cette tâche. Commence par explorer le projet et faire le point sur l’équipe (outil equipe), puis découpe le travail, recrute les membres utiles et suis-les jusqu’au bout. Fais au chef une synthèse de ce qui a été fait à la fin.'
      : 'Commence par explorer le projet, puis réalise la mission. Résume ce que tu as fait à la fin.';
    const firstPrompt = messageWith(`Ta mission : ${mission}\n${start}`, att);
    this.startSession(agent, { firstPrompt, files: att?.files })
      .catch((e) => { if (!this.closing) this.onSessionEvent(agent.id, { type: 'error', message: e.message, kind: e.kind || null, checked: e.checked, report: null }); });
    return this.publicAgent(agent);
  }

  // Démarre (ou reprend) la session d'un membre. Les appels simultanés partagent le même démarrage.
  // firstPrompt : texte ou blocs (avec les images jointes) ; files : ses pièces jointes, pour la simulation.
  startSession(agent, { firstPrompt, resume, files } = {}) {
    if (this.starting.has(agent.id)) return this.starting.get(agent.id);
    const fail = (message, kind) => Object.assign(new Error(message), { kind });
    const promise = (async () => {
      if (this.closing) throw fail('Le bureau se ferme.', null);
      // Un membre réel ne travaille jamais en simulation : si claude semble déconnecté, on revérifie, puis on refuse.
      if (agent.mode === 'real' && this.mode !== 'real') {
        if (this.forceMode) throw fail(`Le bureau est lancé en mode simulé : ${agent.name} travaille avec une vraie session Claude et ne peut pas reprendre ici.`, null);
        await this.refreshAuth();
        if (this.closing) throw fail('Le bureau se ferme.', null);
        // checked : la connexion vient d'être vérifiée, inutile de relancer « claude auth status » pour cette erreur.
        if (this.mode !== 'real') throw Object.assign(fail(`${agent.name} travaille avec une vraie session Claude, mais claude n’est pas connecté pour l’instant. Connecte-toi (claude puis /login dans un terminal), puis clique « Vérifier la connexion ».`, 'auth'), { checked: true });
      }
      // Le dossier du référent est le nôtre : recréé s'il a disparu.
      if (this.supervises(agent) && !existsSync(agent.worktreePath)) await fs.mkdir(agent.worktreePath, { recursive: true }).catch(() => {});
      if (!existsSync(agent.worktreePath)) throw fail(`Le dossier de travail de ${agent.name} est introuvable : ${agent.worktreePath}. Restaure-le (git worktree repair) ou libère ce membre.`, 'missing-worktree');
      // Seuls les événements de la session en place comptent (une ancienne session fermée se tait).
      let session = null;
      const onEvent = (ev) => { if (!session || this.sessions.get(agent.id) === session) this.onSessionEvent(agent.id, ev); };
      if (this.mode === 'real') {
        const { startRealSession } = await import('./session-real.js');
        const blocked = firstPrompt && this.blockFor(agent.role);
        if (blocked) throw fail(blocked.reason, 'limit');
        if (this.closing || !this.data.agents.includes(agent)) throw fail('Ce membre a quitté son poste.', null);
        const project = this.data.projects.find((p) => p.id === agent.projectId);
        // Un ancien membre simulé qui passe en vrai démarre une nouvelle conversation.
        if (agent.mode !== 'real') { agent.sessionId = null; resume = undefined; }
        // Coût : une session reprise repart du total enregistré dans sa conversation ; une nouvelle repart de zéro.
        if (resume) agent.sessionTotal ??= agent.cost || 0;
        else agent.sessionTotal = 0;
        // Autonomie « plan » : une fois le plan validé, la reprise se fait en mode normal (jamais en acceptation automatique).
        const permissionMode = resume && agent.autonomy === 'plan' && agent.liveMode && agent.liveMode !== 'plan' ? 'default' : undefined;
        session = startRealSession(agent, {
          claudePath: bundledClaude() || this.claudePath, projectRoot: project?.path, onEvent, firstPrompt, resume, permissionMode,
          context: this.sessionContext(agent),
          // Relus à chaque demande : un dépôt ajouté à la tâche en cours de route devient lisible aussitôt.
          readRoots: () => this.siblingRoots(agent),
          attachDir: () => this.attachRoot(agent.taskId),
          sharedWith: () => this.membersOf(agent.worktreeId).filter((x) => x.id !== agent.id).map((x) => x.name),
          // Le référent : ses outils pour recruter et coordonner (voir teamState…teamReport).
          team: agent.referent ? this.teamApi(agent.id) : null,
          // Les skills que le chef a importés pour les membres de ce monde (un plugin local).
          plugins: this.memberPlugins(agent),
        });
      } else {
        // Le relecteur et l'enquêteur simulés citent les fichiers du dépôt qu'ils lisent (leur dossier n'en a pas).
        const filesRoot = agent.kind === 'relecteur' ? this.reviewedPaths(agent)[0] : agent.kind === 'enqueteur' ? agent.readRoots?.[0] : undefined;
        // Le relecteur simulé dit avoir lu les fichiers à relire (voir session-sim : il en saute un pour montrer le complément).
        const reads = agent.kind === 'relecteur' ? this.reviewedParts(agent).map((p) => ({ repo: p.project, files: p.files || [] })) : undefined;
        session = startSimSession(agent, { onEvent, firstPrompt, files, speed: this.simSpeed, filesRoot, reads });
      }
      if (agent.mode !== 'real') agent.mode = this.mode;
      this.sessions.set(agent.id, session);
      return session;
    })().finally(() => this.starting.delete(agent.id));
    this.starting.set(agent.id, promise);
    return promise;
  }

  // Ce que le membre sait de son équipe au démarrage de sa session : la tâche et son brief, les collègues de
  // son worktree, les autres dépôts de la tâche (lisibles, jamais modifiables).
  sessionContext(agent) {
    const task = this.data.tasks.find((t) => t.id === agent.taskId);
    const projectName = (id) => this.data.projects.find((p) => p.id === id)?.name || 'dépôt';
    const lead = agent.leadId ? this.data.agents.find((a) => a.id === agent.leadId) : null;
    // Le relecteur : les dépôts qu'il relit (worktree et diff de chacun), son dossier de travail, et les autres dépôts
    // de la tâche (sans changement à sa venue).
    if (agent.kind === 'relecteur') {
      const r = task?.review?.agentId === agent.id ? task.review : null;
      const comp = r?.complement?.agentId === agent.id ? r.complement : null;
      const list = this.reviewedParts(agent);
      const covered = new Set(list.map((p) => p.worktreeId));
      const parts = list.map((p) => {
        const w = task.worktrees.find((x) => x.id === p.worktreeId);
        return w ? { project: p.project || projectName(w.projectId), branch: w.branch, path: w.path, diff: p.diff || null } : null;
      }).filter(Boolean);
      return {
        relecture: {
          task: task?.name, home: agent.worktreePath, parts, complement: comp ? comp.count || 1 : 0, method: this.methodContext(agent),
          others: (task?.worktrees || []).filter((w) => !covered.has(w.id)).map((w) => ({ project: projectName(w.projectId), branch: w.branch, path: w.path })),
        },
      };
    }
    if (agent.kind === 'enqueteur') return { enquete: this.supportContext?.(agent) || {} };
    return {
      task: task ? { name: task.name, brief: task.brief || '' } : null,
      project: projectName(agent.projectId),
      lead: lead?.name || null,
      mates: this.membersOf(agent.worktreeId).filter((a) => a.id !== agent.id).map((a) => ({ name: a.name, mission: a.mission })),
      siblings: (task?.worktrees || []).filter((w) => w.id !== agent.worktreeId)
        .map((w) => ({ project: projectName(w.projectId), branch: w.branch, path: w.path, members: this.membersOf(w.id).map((a) => a.name) })),
    };
  }

  siblingRoots(agent) {
    // L'enquêteur du support lit les dépôts choisis pour son ticket (leurs copies principales), sans les modifier.
    if (agent.kind === 'enqueteur') return (agent.readRoots || []).filter((p) => typeof p === 'string');
    const task = this.data.tasks.find((t) => t.id === agent.taskId);
    return (task?.worktrees || []).filter((w) => w.id !== agent.worktreeId && !git.samePath(w.path, agent.worktreePath)).map((w) => w.path);
  }

  setRequests(a, requests) {
    a.requests = requests;
    a.request = requests[0] || null;
    if (a.request) Object.assign(a, { state: 'waiting', action: 'Attend ta réponse' });
  }

  onSessionEvent(id, ev) {
    const a = this.data.agents.find((x) => x.id === id);
    if (!a) return;
    switch (ev.type) {
      case 'started':
        a.sessionId = ev.sessionId;
        if (ev.mode) { a.liveMode = ev.mode; this.checkMode(a); }
        if (ev.chrome) this.checkChrome(a, ev.chrome);
        if (ev.apiKeySource) {
          // 'none' / 'oauth' : connexion claude.ai (abonnement), sauf fournisseur tiers (Bedrock, Vertex…) ou clé API.
          const env = process.env;
          const thirdParty = this.auth.method === 'third_party' || /^(1|true)$/i.test(env.CLAUDE_CODE_USE_BEDROCK || env.CLAUDE_CODE_USE_VERTEX || env.CLAUDE_CODE_USE_FOUNDRY || '') || !!env.ANTHROPIC_AUTH_TOKEN;
          a.billing = ['none', 'oauth'].includes(ev.apiKeySource) && !thirdParty && !['api_key', 'api_key_helper'].includes(this.auth.method) ? 'subscription' : 'api';
          if (ev.apiKeySource === 'ANTHROPIC_API_KEY' && this.auth.method !== 'api_key' && !this.warnedApiKey) {
            this.warnedApiKey = true;
            this.emit('toast', 'Attention : les sessions utilisent ta clé API (ANTHROPIC_API_KEY), facturée au token, et non ton abonnement claude.ai.');
          }
        }
        break;
      case 'mode': a.liveMode = ev.mode; this.checkMode(a); break;
      case 'ratelimit': this.onRateLimit(ev.info); return;
      // Message du membre : il ne change pas son état, il va seulement au journal de conversation.
      case 'said':
        if (!ev.text) return;
        this.lastSaid.set(id, String(ev.text).trim());
        this.note(a, { kind: 'say', text: ev.text });
        return;
      // Sa liste de tâches : son avancement, affiché sur sa fiche.
      case 'plan': a.todos = Array.isArray(ev.todos) && ev.todos.length ? ev.todos : null; break;
      // Le remplissage de son contexte : sa « fatigue » (fiche, posture, gobelets sur son bureau). Mesuré à la fin
      // de chaque tour, at dit aussi quand il a appelé le modèle pour la dernière fois : le cache de sa conversation
      // expire une heure après (l'interface prévient avant de la recharger). La même mesure, reprise juste après, ne
      // redessine rien.
      case 'context': {
        if (!Number.isFinite(ev.pct)) return;
        const same = a.context?.pct === ev.pct && a.context?.tokens === (ev.tokens ?? null) && a.context?.max === (ev.max ?? null);
        if (same && Date.now() - (a.context.at || 0) < 60000) return;
        a.context = { pct: ev.pct, tokens: ev.tokens ?? null, max: ev.max ?? null, at: Date.now() };
        break;
      }
      // Une compaction en cours (pause café demandée par le chef, ou compaction automatique) : il boit son café.
      // compacting et handoff passent à false ou null, jamais supprimés : l'interface fusionne chaque mise à jour
      // dans sa copie du membre, un champ absent y resterait.
      case 'compacting':
        if (!!a.compacting === !!ev.on) return;
        a.compacting = !!ev.on;
        break;
      // Fin de la pause café : son état et son compte rendu ne changent pas, le journal dit ce qu'elle a libéré.
      case 'compacted': {
        a.compacting = false;
        const k = (n) => `${Math.round(n / 1000)} k`;
        if (ev.ok) this.note(a, { kind: 'info', text: `Pause café : sa conversation est résumée${ev.before > 0 && ev.after >= 0 ? `, son contexte passe de ${k(ev.before)} à ${k(ev.after)} tokens` : ''}.` });
        else {
          this.note(a, { kind: 'info', text: `Pause café : ${ev.message || 'la conversation n’a pas pu être résumée.'}` });
          if (ev.message !== 'Pause café interrompue.') this.emit('toast', { text: `La pause café de ${a.name} n’a pas abouti : ${ev.message || 'la conversation n’a pas pu être résumée.'}`, world: this.agentWorld(a) });
        }
        break;
      }
      case 'working':
        if (ev.log === 'step' || ev.log === 'note') this.note(a, { kind: ev.log, text: ev.action });
        if (!a.requests?.length) Object.assign(a, { state: 'working', action: ev.action });
        break;
      case 'waiting': {
        const r = ev.request || {};
        this.note(a, { kind: 'ask', requestId: r.id, tool: r.tool, title: r.title, detail: r.detail, full: r.full && r.full !== r.detail ? String(r.full).slice(0, 4000) : null, why: r.why, outside: !!(r.outside || r.blockedPath) || null, questions: r.questions || null });
        this.setRequests(a, [...(a.requests || []), ev.request]);
        a.news = (a.news || 0) + 1;
        break;
      }
      case 'request-cancelled': {
        // Demande déjà retirée (pause, résultat) : rien à changer.
        if (!(a.requests || []).some((r) => r.id === ev.requestId)) return;
        this.note(a, { kind: 'decision', requestId: ev.requestId, decision: 'cancelled' });
        this.setRequests(a, a.requests.filter((r) => r.id !== ev.requestId));
        if (!a.requests.length) Object.assign(a, { state: 'working', action: 'Demande annulée, reprend son travail' });
        break;
      }
      case 'idle': Object.assign(a, { state: 'idle', action: ev.action, request: null, requests: [] }); break;
      case 'paused':
        this.lastSaid.delete(id);
        this.note(a, { kind: 'end', outcome: 'paused', text: a.pausedFor || 'Mis en pause à ta demande' });
        // Fin du tour interrompu par une pause : en pause, sauf si d'autres consignes attendent leur tour.
        if (ev.more) Object.assign(a, { state: 'working', action: 'Passe à ta consigne suivante', request: null, requests: [] });
        else Object.assign(a, { state: 'idle', action: a.pausedFor || 'En pause à ta demande', request: null, requests: [] });
        break;
      case 'done': case 'error': {
        // Fin du tour dans le journal. Le compte rendu y est déjà quand c'est son dernier message (vraie session).
        const said = this.lastSaid.get(id);
        this.lastSaid.delete(id);
        const report = ev.report && String(ev.report).trim() !== said ? ev.report : null;
        this.note(a, ev.type === 'done' ? { kind: 'end', outcome: 'done', text: ev.summary, report } : { kind: 'end', outcome: 'error', text: ev.message, errorKind: ev.kind || null, report });
        // Le message d'un tour réussi et le détail d'une erreur sont gardés à part : une erreur n'efface pas le compte rendu.
        if (ev.type === 'done') Object.assign(a, { report: ev.report ?? null, errorReport: null });
        else a.errorReport = ev.report ?? null;
        if (ev.more) {
          // D'autres consignes du chef suivent : le membre n'a pas fini.
          Object.assign(a, { state: 'working', action: ev.type === 'error' ? `Erreur (${ev.message}) : passe à ta consigne suivante` : 'Passe à ta consigne suivante', request: null, requests: [], errorKind: null });
          break;
        }
        Object.assign(a, { state: ev.type, action: ev.type === 'done' ? ev.summary : ev.message, request: null, requests: [], errorKind: ev.type === 'error' ? ev.kind || null : null });
        if (ev.type === 'done') a.summary = ev.summary;
        // Une nouvelle pour le chef : « À lire », ou « À toi » s'il pose une question ou est bloqué. La simple fin de
        // tour d'une recrue est lue d'office : son référent en reçoit la nouvelle et en fera la synthèse au chef.
        a.question = ev.type === 'done' && endsWithQuestion(ev.report);
        a.news = (a.news || 0) + 1;
        if (ev.type === 'done' && !a.question && this.leadOf(a)) a.seenNews = a.news;
        // La jauge de limite se met à jour de temps en temps, au fil du travail.
        if (this.mode === 'real' && Date.now() - (this.lastUsageAt || 0) > 5 * 60 * 1000) this.refreshUsage().catch(() => {});
        // Connexion perdue : la vérification met à jour le mode et l'interface propose de se reconnecter.
        if (ev.kind === 'auth' && !ev.checked && !this.forceMode) this.refreshAuth().catch(() => {});
        break;
      }
      case 'cost': {
        // total_cost_usd est cumulatif pour une session ; un résultat à 0 (échec au démarrage) est ignoré.
        if (!ev.total) break;
        const last = a.sessionTotal || 0;
        const delta = ev.total >= last ? ev.total - last : ev.total;
        a.sessionTotal = ev.total;
        a.cost = Math.round(((a.cost || 0) + delta) * 10000) / 10000;
        // La consommation de la tâche (ou du ticket analysé) : elle reste dans son archive.
        const task = this.data.tasks.find((t) => t.id === a.taskId);
        if (task) task.cost = Math.round(((task.cost || 0) + delta) * 10000) / 10000;
        if (a.ticket) this.supportCost?.(a.ticket, delta);
        this.data.cost[today()] = Math.round(((this.data.cost[today()] || 0) + delta) * 10000) / 10000;
        this.emit('cost', this.data.cost[today()]);
        break;
      }
      case 'ended': {
        // La session ne lit plus rien : la prochaine consigne en relancera une (en reprenant la conversation).
        this.sessions.delete(id);
        a.compacting = false;
        // On n'oublie la conversation que si sa reprise a été refusée parce qu'elle n'existe plus.
        if (ev.resumeRejected) { a.sessionId = null; a.sessionTotal = 0; }
        if (a.state === 'working' || a.state === 'waiting') {
          this.note(a, { kind: 'info', text: 'Sa session s’est terminée en cours de travail : donne une consigne pour la relancer.' });
          Object.assign(a, { state: 'idle', action: 'Session terminée : donne une consigne pour la relancer', request: null, requests: [] });
        }
        break;
      }
      default: return;
    }
    this.save();
    this.emit('agent', this.publicAgent(a));
    if (a.leadId) this.newsFor(a, ev);
    // Des nouvelles attendaient que le référent soit disponible (demande en cours, pause), ou que ses recrues aient
    // fini : on réessaie quand il change d'état, ou quand l'une d'elles s'arrête.
    if (a.referent && this.leadNews.get(a.id)?.length && !this.leadTimers.has(a.id)) this.scheduleLead(a.id);
    if (a.leadId && a.state !== 'working' && a.state !== 'waiting' && this.leadNews.get(a.leadId)?.length && !this.leadTimers.has(a.leadId)) this.scheduleLead(a.leadId);
    // Fin d'un tour du relecteur ou de l'enquêteur : le Bureau lit ce qu'il rend (remarques, analyse du ticket).
    if (ev.type === 'done' && !ev.more && !this.closing) {
      if (a.kind === 'relecteur') this.relectureTurn(a, ev.report).catch((e) => this.emit('toast', `Relecture : ${e.message}`));
      if (a.kind === 'enqueteur') this.supportTurn?.(a, ev.report).catch((e) => this.emit('toast', `Support : ${e.message}`));
    }
  }

  // ---------- Le référent : ses recrues, ses outils, les nouvelles qu'il reçoit ----------
  // Ce qu'une recrue fait d'important est écrit à son référent : elle a fini, elle est bloquée, elle pose une
  // question (le référent peut y répondre par une consigne). Ses demandes de permission restent au chef.
  // Les nouvelles sont regroupées : une fin de tour attend que toutes ses recrues aient fini (un seul tour du
  // référent par vague de travail) ; une question ou un blocage part tout de suite (urgent).
  newsFor(a, ev) {
    if (ev.more) return;
    if (ev.type === 'done') this.tellLead(a, `${a.name} a terminé : ${ev.summary || 'mission terminée'}. Son compte rendu complet : compte_rendu("${a.name}").`);
    else if (ev.type === 'error' && ev.kind !== 'limit') this.tellLead(a, `${a.name} est bloqué : ${ev.message}`, true);
    else if (ev.type === 'waiting' && ev.request?.tool === 'Question') {
      this.tellLead(a, `${a.name} pose une question (le chef la voit aussi) : ${(ev.request.questions || []).map((q) => q.question).join(' / ') || ev.request.detail}. Tu peux y répondre avec consigne.`, true);
    }
  }

  leadOf(a) { return a.leadId ? this.data.agents.find((x) => x.id === a.leadId && x.referent) || null : null; }

  tellLead(a, text, urgent = false) {
    const lead = this.leadOf(a);
    if (!lead) return;
    const news = this.leadNews.get(lead.id) || [];
    news.push({ text, urgent });
    this.leadNews.set(lead.id, news.slice(-LEAD_NEWS_MAX));
    this.scheduleLead(lead.id);
  }

  // Des recrues du référent travaillent encore (ou attendent une décision du chef) : ses nouvelles non urgentes attendent.
  recruitsBusy(leadId) {
    return this.data.agents.some((x) => x.leadId === leadId && (x.state === 'working' || x.state === 'waiting' || this.starting.has(x.id)));
  }

  // force : les nouvelles suivent une consigne du chef, sans attendre que les recrues aient fini (voir flushLead).
  scheduleLead(id, { force = false } = {}) {
    clearTimeout(this.leadTimers.get(id));
    if (force) (this.leadForced ||= new Set()).add(id);
    const timer = setTimeout(() => { this.flushLead(id, { force: !!this.leadForced?.delete(id) }).catch(() => {}); }, LEAD_DELAY);
    timer.unref?.();
    this.leadTimers.set(id, timer);
  }

  // Transmet les nouvelles au référent, en un seul message. Elles attendent tant qu'il a une demande en cours (un
  // message y répondrait à la place du chef), qu'il est en pause ou arrêté par le chef, ou que la limite est atteinte :
  // elles partent dès qu'il redevient disponible (événement suivant, ou prochaine consigne du chef). Sans nouvelle
  // urgente, elles attendent aussi que ses recrues aient toutes fini (fin de tour ou départ de l'une d'elles).
  // force : la consigne du chef vient de partir, les nouvelles la suivent sans attendre les recrues.
  async flushLead(id, { force = false } = {}) {
    this.leadTimers.delete(id);
    const lead = this.data.agents.find((x) => x.id === id);
    if (!lead) { this.leadNews.delete(id); return; }
    const news = this.leadNews.get(id);
    if (!news?.length || this.closing) return;
    if (lead.requests?.length || lead.pausedFor || this.delivering.has(lead.worktreeId) || this.starting.has(id)) return;
    if ((lead.mode === 'real' || this.mode === 'real') && this.blockFor(lead.role)) return;
    const textOf = (n) => (typeof n === 'string' ? n : n.text);
    if (!force && !news.some((n) => n.urgent) && this.recruitsBusy(id)) return;
    this.leadNews.delete(id);
    const text = `Nouvelles de ton équipe :\n${news.map((n) => `- ${textOf(n)}`).join('\n')}`;
    try {
      await this.instruct(id, text, { via: 'bureau', shown: 'Lit les nouvelles de son équipe', logText: news.map(textOf).join('\n') });
    } catch {
      if (this.data.agents.includes(lead)) this.leadNews.set(id, [...news, ...(this.leadNews.get(id) || [])].slice(-LEAD_NEWS_MAX));
    }
  }

  // Les outils du référent (session-real.js en fait des outils MCP) : relus à chaque appel.
  teamApi(leadId) {
    return {
      state: async () => this.teamState(leadId),
      recruit: async (args) => this.teamRecruit(leadId, args),
      talk: async (name, text) => this.teamTalk(leadId, name, text),
      report: async (name) => this.teamReport(leadId, name),
    };
  }

  leadOrThrow(leadId) {
    const lead = this.data.agents.find((a) => a.id === leadId && a.referent);
    if (!lead) throw new Error('Tu n’es plus le référent de cette tâche.');
    return lead;
  }

  // Un membre de la tâche du référent, par son nom.
  memberNamed(lead, name) {
    const wanted = String(name || '').trim().toLowerCase();
    const m = this.data.agents.find((a) => a.taskId === lead.taskId && a.id !== lead.id && a.kind !== 'relecteur' && a.name.toLowerCase() === wanted);
    if (!m) throw new Error(`Aucun membre « ${String(name || '').trim()} » dans ta tâche. Utilise equipe pour voir les noms.`);
    return m;
  }

  teamState(leadId) {
    const lead = this.leadOrThrow(leadId);
    const task = this.taskOrThrow(lead.taskId);
    const projectName = (id) => this.data.projects.find((p) => p.id === id)?.name || 'dépôt';
    // L'inspecteur du Bureau de contrôle n'est pas de son équipe : il passe, relit et repart.
    const members = this.data.agents.filter((a) => a.taskId === task.id && a.id !== lead.id && a.kind !== 'relecteur');
    const others = this.data.projects.filter((p) => worldOf(p) === worldOf(task) && !task.worktrees.some((w) => w.projectId === p.id));
    const free = [...Array(DESKS_PER_TASK).keys()].filter((s) => !members.some((a) => a.slot === s)).length;
    const lines = [`Tâche « ${task.name} » (branche ${task.branch}).`];
    if (this.supervises(lead)) lines.push(`Ton dossier de notes (hors des dépôts) : ${lead.worktreePath}`);
    lines.push('', task.worktrees.length ? `Dépôts de la tâche (un worktree chacun${this.supervises(lead) ? ', en lecture seule pour toi' : ''}) :` : 'La tâche n’a pas encore de dépôt.');
    for (const w of task.worktrees) {
      const here = members.filter((a) => a.worktreeId === w.id).map((a) => a.name);
      lines.push(`- ${projectName(w.projectId)} (branche ${w.branch}) : ${w.path}${w.id === lead.worktreeId ? ' (le tien)' : ''}${here.length ? ` — ${here.join(', ')}` : ''}`);
    }
    if (others.length) lines.push(`Autres dépôts branchés (recruter sur l’un d’eux l’ajoute à la tâche) : ${others.map((p) => p.name).join(', ')}.`);
    lines.push('', `Postes libres : ${free} sur ${DESKS_PER_TASK}.`, '', members.length ? 'Membres :' : 'Aucun membre pour l’instant.');
    for (const a of members) {
      lines.push(`- ${a.name} — ${ROLE_LABELS[a.role] || a.role}, ${AUTONOMY_LABELS[a.autonomy] || a.autonomy}, dépôt ${projectName(a.projectId)} — ${a.leadId === lead.id ? 'ta recrue' : 'recrue du chef (lui seul lui donne des consignes)'}`);
      lines.push(`  État : ${STATE_LABELS[a.state] || a.state}${a.action ? ` (${a.action})` : ''}`);
      lines.push(`  Mission : ${a.mission}`);
      if (a.summary) lines.push(`  Dernier résumé : ${a.summary}`);
    }
    return lines.join('\n');
  }

  async teamRecruit(leadId, { depot, mission, profil, autonomie } = {}) {
    const lead = this.leadOrThrow(leadId);
    const task = this.taskOrThrow(lead.taskId);
    const wanted = String(depot || '').trim().toLowerCase();
    const named = (p) => p && p.name.toLowerCase() === wanted;
    const wt = wanted ? task.worktrees.find((w) => named(this.data.projects.find((p) => p.id === w.projectId)))
      : task.worktrees.length === 1 ? task.worktrees[0] : null;
    const project = !wt && wanted ? this.data.projects.find((p) => named(p) && worldOf(p) === worldOf(task)) : null;
    if (!wt && !project) throw new Error(wanted ? `Aucun dépôt « ${String(depot).trim()} » branché ici. Utilise equipe pour voir les dépôts.` : 'Précise le dépôt (depot) : la tâche en a plusieurs.');
    const a = await this.recruit({ taskId: task.id, worktreeId: wt?.id, projectId: wt ? undefined : project.id, mission, role: ROLES.has(profil) ? profil : 'poly', autonomy: autonomie || lead.autonomy }, { lead });
    return `${a.name} rejoint l’équipe : ${ROLE_LABELS[a.role]}, ${AUTONOMY_LABELS[a.autonomy]}, dans le worktree de ${this.data.projects.find((p) => p.id === a.projectId)?.name || 'ce dépôt'}. ${a.state === 'idle' ? 'La limite de l’abonnement est atteinte : sa mission commencera à la reprise.' : 'Le Bureau t’écrira quand ce membre aura fini, sera bloqué ou posera une question.'}`;
  }

  async teamTalk(leadId, name, text) {
    const lead = this.leadOrThrow(leadId);
    const m = this.memberNamed(lead, name);
    text = String(text || '').trim();
    if (!text) throw new Error('Écris le message (texte).');
    if (m.leadId !== lead.id) throw new Error(`${m.name} est une recrue du chef : seul le chef lui donne des consignes.`);
    // Une demande de permission en cours : un message y répondrait à la place du chef.
    if ((m.requests || []).some((r) => r.tool !== 'Question')) throw new Error(`${m.name} attend une décision du chef (${m.request?.detail || 'une permission'}) : réessaie une fois que le chef aura répondu.`);
    if (m.pausedFor) throw new Error(`${m.name} est en pause (${m.pausedFor}) : seul le chef peut le relancer.`);
    await this.instruct(m.id, `Message de ${lead.name}, ton référent :\n${text}`, { via: 'referent', from: lead.name, logText: text });
    return `Message transmis à ${m.name}.`;
  }

  teamReport(leadId, name) {
    const lead = this.leadOrThrow(leadId);
    const m = this.memberNamed(lead, name);
    const lines = [`${m.name} — ${STATE_LABELS[m.state] || m.state}${m.action ? ` (${m.action})` : ''}.`, `Mission : ${m.mission}`];
    if (m.state === 'error' && m.errorReport) lines.push('', 'Détail de l’erreur :', m.errorReport);
    lines.push('', m.report ? `Dernier compte rendu :\n${m.report}` : 'Pas encore de compte rendu.');
    return lines.join('\n');
  }

  // ---------- Limites d'utilisation de l'abonnement ----------
  setLimits(next) {
    // Blocage expiré : il tombe, avec l'indication d'usage payant qu'il avait déclenchée.
    if (next.block && next.block.until <= Date.now()) {
      const ov = { ...next.overage, inUse: false };
      next = { ...next, block: null, overage: { ...ov, label: overageLabel(ov) } };
    }
    if (!next.block && this.data.limitBlock) { delete this.data.limitBlock; this.save(); }
    this.limits = next;
    this.emit('limits', next);
  }

  // Lues sur une session en cours, sinon par une courte sonde de Claude Code (aucune requête au modèle).
  refreshUsage() {
    if (this.usageCheck) return this.usageCheck;
    this.usageCheck = (async () => {
      if (this.mode !== 'real' || this.closing) return this.limits;
      let resp = null;
      const live = [...this.sessions.values()].find((s) => typeof s.usage === 'function');
      if (live) {
        let timer;
        const late = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('délai dépassé')), 10000); });
        try { resp = await Promise.race([live.usage(), late]); } catch { resp = null; } finally { clearTimeout(timer); }
      }
      if (!resp && !this.closing) { try { resp = await probeUsage({ claudePath: bundledClaude() || this.claudePath }); } catch { resp = null; } }
      this.lastUsageAt = Date.now();
      if (!resp) return { ...this.limits, refreshFailed: true };
      const next = fromUsage(resp, this.limits);
      if (next.refreshFailed) return next;
      this.setLimits(next);
      // Une fenêtre déjà pleine bloque tout de suite, avant la moindre requête (même après un redémarrage).
      const full = this.limits.windows.filter((w) => ['five_hour', 'seven_day'].includes(w.key) && (w.pct ?? 0) >= 100 && w.resetsAt > Date.now());
      if (full.length) {
        const until = Math.max(...full.map((w) => w.resetsAt));
        this.stopForLimit(until, `Limite de ton abonnement atteinte (${full.map((w) => w.label).join(', ')}) : les membres sont en pause jusqu’à la remise à zéro, ${this.when(until)}.`);
      }
      return this.limits;
    })().finally(() => { this.usageCheck = null; });
    return this.usageCheck;
  }

  // « vers 19:40 », ou avec le jour quand la remise à zéro est loin.
  when(ms) {
    const d = new Date(ms);
    return ms - Date.now() > 20 * 3600 * 1000
      ? `${d.toLocaleDateString('fr-FR', { weekday: 'long' })} vers ${d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`
      : `vers ${d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`;
  }

  onRateLimit(info) {
    if (!info) return;
    this.setLimits(fromRateLimit(info, this.limits));
    const now = Date.now();
    const win = this.limits.windows.find((w) => w.key === info.rateLimitType);
    // Arrondie à la minute, comme dans la jauge.
    const evReset = info.resetsAt ? Math.round((info.resetsAt < 1e12 ? info.resetsAt * 1000 : info.resetsAt) / 60000) * 60000 : 0;
    // Garde-fou : jamais d'usage supplémentaire payant. Limite atteinte, ou dépassement en cours : tout s'arrête.
    const overage = !!(info.isUsingOverage || info.overageInUse);
    if (overage || info.status === 'rejected') {
      const roles = overage ? null : SCOPED_LIMITS[info.rateLimitType] || null;
      // Fin du blocage : seulement des remises à zéro futures, tirées de ce relevé (pas d'un ancien statut).
      const fresh = new Set([...Object.keys(info.unifiedWindows || {}), info.rateLimitType]);
      const cands = roles
        ? [win?.resetsAt, evReset]
        : [...this.limits.windows.filter((w) => (fresh.has(w.key) && w.status === 'rejected') || (w.pct ?? 0) >= 100).map((w) => w.resetsAt), win?.resetsAt, evReset];
      const future = cands.filter((t) => t > now);
      const until = future.length ? Math.max(...future) : now + 60 * 60 * 1000;
      this.stopForLimit(until, overage
        ? `Limite de ton abonnement atteinte : le bureau a arrêté les membres pour ne pas utiliser d’usage supplémentaire payant. Reprise possible ${this.when(until)}.`
        : `Limite de ton abonnement atteinte${win ? ` (${win.label})` : ''} : ${roles ? 'les membres de ce profil sont' : 'les membres sont'} en pause jusqu’à la remise à zéro, ${this.when(until)}.`, roles);
      return;
    }
    // Avertissement une seule fois par période, quel que soit le membre.
    if (info.status === 'allowed_warning') {
      const key = `${info.rateLimitType}:${info.resetsAt}`;
      if (this.limitWarned === key) return;
      this.limitWarned = key;
      this.emit('toast', `Tu approches de la limite${win ? ` « ${win.label} »` : ''} de ton abonnement${win?.pct != null ? ` (${Math.round(win.pct)} %)` : ''}${win?.resetsAt ? ` : remise à zéro ${this.when(win.resetsAt)}` : ''}.`);
    }
  }

  // Arrête les membres concernés : leur session est fermée (une simple pause laisserait passer les consignes en file),
  // leur conversation est gardée pour reprendre après la remise à zéro. roles : null = tout le monde.
  stopForLimit(until, reason, roles = null) {
    const known = this.limits.block;
    const block = { until, reason, roles };
    this.data.limitBlock = block;
    this.setLimits({ ...this.limits, block });
    for (const a of this.data.agents) {
      if (roles && !roles.includes(a.role)) continue;
      if (this.delivering.has(a.worktreeId)) continue;
      const s = this.sessions.get(a.id);
      const starting = this.starting.get(a.id);
      if (s) {
        this.sessions.delete(a.id);
        Promise.resolve(s.closeAndWait ? s.closeAndWait() : s.close()).catch(() => {});
      }
      starting?.then((x) => { if (x && this.sessions.get(a.id) === x) this.sessions.delete(a.id); x?.close(); }, () => {});
      if (s || starting || a.state === 'working' || a.state === 'waiting') {
        if (a.state === 'working' || a.state === 'waiting') this.note(a, { kind: 'info', text: `Arrêté par le bureau : ${reason}` });
        Object.assign(a, { state: 'idle', action: LIMIT_LABEL, pausedFor: LIMIT_LABEL, request: null, requests: [] });
        this.emit('agent', this.publicAgent(a));
      }
    }
    this.save();
    if (!known || known.until !== until || known.reason !== reason) this.emit('toast', reason);
  }

  // Pendant un blocage de limite, aucun nouveau travail réel ne démarre (pour le profil concerné s'il est limité).
  blockFor(role) {
    const b = this.limits.block;
    if (!b) return null;
    if (b.until <= Date.now()) { this.setLimits(this.limits); return null; }
    return !b.roles || b.roles.includes(role) ? b : null;
  }

  notBlocked(role) {
    const b = this.blockFor(role);
    if (b) throw new Error(b.reason);
  }

  agentOrThrow(id) {
    const a = this.data.agents.find((x) => x.id === id);
    if (!a) throw new Error('Membre introuvable.');
    return a;
  }

  // Pendant la livraison d'un worktree, rien n'y bouge : pas de consigne, de décision ni de départ de ses membres.
  notDelivering(a) {
    if (this.delivering.has(a.worktreeId)) throw new Error(`Livraison du worktree de ${a.name} en cours : attends qu’elle soit terminée.`);
    return a;
  }

  // La décision porte sur une demande précise : celle que le chef a vue à l'écran.
  decide(id, requestId, decision) {
    const a = this.notDelivering(this.agentOrThrow(id));
    if (!['approve', 'deny', 'always'].includes(decision)) throw new Error('Décision inconnue.');
    const req = (a.requests || []).find((r) => r.id === requestId);
    if (!req) throw new Error(`Cette demande de ${a.name} n’est plus valable.`);
    // Une question ne s'autorise pas : on y répond (answer), ou on le laisse choisir (refus).
    if (req.tool === 'Question' && decision !== 'deny') throw new Error(`${a.name} te pose une question : choisis une réponse.`);
    if (decision === 'always' && req.noAlways) throw new Error('Cette demande ne peut pas être autorisée définitivement.');
    if (!this.sessions.get(id)?.decide(requestId, decision)) throw new Error('Cette demande n’est plus valable.');
    const question = req.tool === 'Question';
    this.note(a, { kind: 'decision', requestId, decision: question ? 'free' : decision, text: req.detail });
    this.setRequests(a, a.requests.filter((r) => r.id !== requestId));
    if (!a.requests.length) Object.assign(a, { state: 'working', action: question ? 'Choisit lui-même et continue' : decision === 'deny' ? 'Cherche une autre approche' : 'Reprend son travail' });
    this.save();
    this.emit('agent', this.publicAgent(a));
    return true;
  }

  // Réponse du chef à une question de Claude : answers associe le texte de chaque question à la réponse
  // (libellé d'une option, plusieurs libellés séparés par des virgules, ou texte libre).
  answer(id, requestId, answers) {
    const a = this.notDelivering(this.agentOrThrow(id));
    const req = (a.requests || []).find((r) => r.id === requestId);
    if (!req) throw new Error(`Cette question de ${a.name} n’est plus valable.`);
    if (req.tool !== 'Question') throw new Error('Cette demande n’est pas une question.');
    const clean = {};
    for (const q of req.questions || []) {
      const v = String(answers?.[q.question] ?? '').trim();
      if (v) clean[q.question] = v.slice(0, 4000);
    }
    if (!Object.keys(clean).length) throw new Error('Choisis ou écris une réponse.');
    if (!this.sessions.get(id)?.answer?.(requestId, clean)) throw new Error('Cette question n’est plus valable.');
    this.note(a, { kind: 'decision', requestId, decision: 'reply', answers: clean });
    this.setRequests(a, a.requests.filter((r) => r.id !== requestId));
    if (!a.requests.length) Object.assign(a, { state: 'working', action: `Reprend avec ta réponse : « ${Object.values(clean).join(' ; ').slice(0, 60)} »` });
    this.save();
    this.emit('agent', this.publicAgent(a));
    return true;
  }

  // via : d'où vient le message, pour l'historique (consigne, relance après une erreur, reprise après une pause).
  talk(id, text, files, via) { return this.instruct(id, text, { files, via: VIA.has(via) ? via : 'consigne' }); }

  // shown : ligne d'activité affichée pendant que le membre applique la consigne (par défaut, son début).
  // files : pièces jointes venues de l'interface ; saved : pièces jointes déjà copiées (message à toute l'équipe).
  // via et logText : ce que l'historique de la conversation retient du message (par défaut, le texte envoyé) ; from :
  // qui l'envoie quand ce n'est pas le chef (le référent du membre).
  async instruct(id, text, { shown, files, saved, via = 'consigne', logText, from } = {}) {
    const a = this.notDelivering(this.agentOrThrow(id));
    text = String(text || '').trim();
    const items = saved ? [] : readAttachments(files);
    if (!text && !items.length && !saved?.files?.length) throw new Error('Écris une consigne.');
    const real = a.mode === 'real' || this.mode === 'real';
    if (real) this.notBlocked(a.role);
    let att = saved || (items.length ? await saveAttachments(this.attachRoot(a.taskId), items) : null);
    // Pièces jointes d'une mission jamais commencée (limite atteinte au recrutement) : signalées maintenant, par leur chemin.
    const unsent = (a.unsentFiles || []).map((f) => ({ ...f, image: false }));
    if (unsent.length) att = { files: [...unsent, ...(att?.files || [])], images: att?.images || [] };
    const body = text || 'Regarde les pièces jointes ci-dessous.';
    const content = messageWith(body, att);
    const session = this.sessions.get(id) || await this.starting.get(id)?.catch(() => null);
    if (real) this.notBlocked(a.role);
    a.pausedFor = null;
    // Une consigne envoyée pendant une demande y répond : la demande est mise de côté, puis la consigne suit
    // comme un vrai message du chef (Claude la lit entre deux étapes du même tour).
    // Une question de Claude en attente, sans pièce jointe : le texte du chef en est la réponse (pas de message en plus).
    let answered = false, replied = false;
    if (session) {
      const ids = session.pendingIds ? session.pendingIds() : (a.requests || []).map((r) => r.id);
      for (const rid of ids) {
        const req = (a.requests || []).find((r) => r.id === rid);
        if (req?.tool === 'Question' && session.answer && !att?.files?.length) {
          const answers = Object.fromEntries((req.questions || []).map((q) => [q.question, body]));
          if (session.answer(rid, answers)) { replied = true; this.note(a, { kind: 'decision', requestId: rid, decision: 'reply', answers }); continue; }
        }
        if (!session.decide(rid, 'deny', body)) continue;
        answered = true;
        this.note(a, { kind: 'decision', requestId: rid, decision: 'answered', text: req?.detail });
      }
    }
    if (replied && !answered) {
      Object.assign(a, { state: 'working', action: `Reprend avec ta réponse : « ${body.slice(0, 60)} »`, request: null, requests: [], errorKind: null });
      this.save();
      this.emit('agent', this.publicAgent(a));
      return true;
    }
    // Le message va au journal avant les premières étapes qu'il déclenche (une session en cours peut réagir aussitôt).
    // Un nouveau tour commence : une liste de tâches entièrement faite appartient au tour précédent.
    const logged = () => {
      this.lastSaid.delete(id);
      this.note(a, { kind: 'chef', via: answered && via === 'consigne' ? 'reponse' : via, text: logText ?? text, files: fileNames(att), ...(from ? { from } : {}) });
      if (a.todos?.length && a.todos.every((t) => t.status === 'completed')) a.todos = null;
      a.turnAt = Date.now();
    };
    if (session) {
      logged();
      session.talk(content, att?.files);
    } else {
      try {
        const resume = resumeId(a);
        // Il repart à neuf : la nouvelle conversation commence par où il en était.
        const first = a.handoff && !resume ? messageWith(handoffPrompt(a.handoff, body, { lead: this.supervises(a) }), att) : content;
        await this.startSession(a, { firstPrompt: first, resume, files: att?.files });
        a.handoff = null;
      } catch (e) {
        if (e.kind) this.onSessionEvent(id, { type: 'error', message: e.message, kind: e.kind, checked: e.checked, report: null });
        throw e;
      }
      // Une nouvelle session ne produit rien avant d'avoir démarré : le message est noté une fois qu'elle l'a reçu.
      if (this.data.agents.includes(a)) logged();
    }
    if (!this.data.agents.includes(a)) throw new Error('Ce membre a quitté son poste.');
    if (unsent.length) delete a.unsentFiles;
    const what = text || att.files.map((f) => f.name).join(', ');
    Object.assign(a, { state: 'working', action: shown || `${answered ? 'Répond' : 'Applique ta consigne'} : « ${what.slice(0, 60)} »${attachLabel(att)}`, request: null, requests: [], errorKind: null });
    this.save();
    this.emit('agent', this.publicAgent(a));
    // Un référent relancé par le chef reçoit les nouvelles de son équipe qui l'attendaient.
    if (a.referent && via !== 'bureau' && this.leadNews.get(id)?.length) this.scheduleLead(id, { force: true });
    // Le chef remet la tâche au travail : elle n'est plus en attente.
    const task = via !== 'bureau' ? this.data.tasks.find((t) => t.id === a.taskId) : null;
    if (task?.wait) this.endTaskWait(task.id);
    return true;
  }

  // reason : texte affiché pendant la pause (par défaut, une pause demandée par le chef).
  // all : arrêt complet, ses messages encore en attente sont annulés aussi (voir stop).
  async pause(id, reason = 'En pause à ta demande', { all = false } = {}) {
    const a = this.notDelivering(this.agentOrThrow(id));
    a.pausedFor = reason;
    const session = this.sessions.get(id) || await this.starting.get(id)?.catch(() => null);
    const res = session ? await session.pause({ all: !!all }) : { interrupted: false, stillQueued: 0, cancelled: 0 };
    if (res.cancelled) this.note(a, { kind: 'info', text: res.cancelled > 1 ? `Tes ${res.cancelled} messages en attente sont annulés : il ne les lira pas.` : 'Ton message en attente est annulé : il ne le lira pas.' });
    if (res.stillQueued) Object.assign(a, { state: 'working', action: 'Arrête cette tâche et passe à tes consignes en attente', request: null, requests: [] });
    // Rien n'a été interrompu mais une demande attend toujours : elle reste affichée.
    else if (!res.interrupted && session?.pendingIds?.().length) return true;
    else Object.assign(a, { state: 'idle', action: reason, request: null, requests: [] });
    this.save();
    this.emit('agent', this.publicAgent(a));
    return true;
  }

  // Arrêter un membre (le chef s'est trompé de question, ou veut lui dire autre chose) : son tour s'arrête net, ses
  // demandes en cours et ses messages encore en attente sont annulés. Sa conversation reste : la consigne suivante
  // repart de là.
  async stop(id) {
    return this.pause(id, STOP_LABEL, { all: true });
  }

  // Mode auto demandé mais pas appliqué (indisponible pour ce compte ou ce modèle, ou retiré en cours de route) :
  // le membre travaille avec les validations habituelles, le chef est prévenu une fois.
  checkMode(a) {
    const off = a.autonomy === 'auto' && NOT_AUTO.has(a.liveMode);
    const warning = off ? `Le mode auto n’est pas appliqué pour ${a.name} (indisponible pour ce compte ou ce modèle) : ses actions te sont soumises comme en mode normal.` : null;
    // Message propre à un membre : seul son monde l'affiche.
    if (warning && a.modeWarning !== warning) this.emit('toast', { text: warning, world: this.agentWorld(a) });
    a.modeWarning = warning;
  }

  // Accès à Chrome donné mais absent de la session : Claude in Chrome désactivé pour ce compte ou cette organisation,
  // ou impossible à brancher. Le chef est prévenu une fois.
  checkChrome(a, status) {
    const warning = !a.chrome || ['connected', 'pending'].includes(status) ? null
      : status === 'absent' ? `Claude Code n’a pas branché Chrome pour ${a.name} : Claude in Chrome est peut-être désactivé pour ton compte ou ton organisation.`
        : `Chrome n’a pas pu être branché pour ${a.name} : vérifie que l’extension Claude est installée et connectée dans Chrome.`;
    if (warning && a.chromeWarning !== warning) {
      this.note(a, { kind: 'info', text: warning });
      this.emit('toast', { text: warning, world: this.agentWorld(a) });
    }
    a.chromeWarning = warning;
  }

  // Donne ou retire l'accès à Chrome. C'est une option de démarrage de Claude Code : la session en place se ferme
  // (sa conversation est gardée) et la prochaine consigne la relance avec le nouvel accès. Pas en plein travail.
  async setChrome(id, on) {
    const a = this.notDelivering(this.agentOrThrow(id));
    on = on === true;
    if (!!a.chrome === on) return this.publicAgent(a);
    const session = this.sessions.get(id);
    if (a.state === 'working' || a.state === 'waiting' || this.starting.has(id) || session?.isTurnActive?.()) {
      throw new Error(`${a.name} est en plein travail : mets-le en pause, ou attends qu’il ait fini, pour changer son accès à Chrome.`);
    }
    a.chrome = on;
    a.chromeWarning = null;
    if (session) {
      this.sessions.delete(id);
      await Promise.resolve(session.closeAndWait ? session.closeAndWait() : session.close()).catch(() => {});
    }
    this.note(a, { kind: 'info', text: on ? 'Accès à Chrome donné : il vaut à partir de ta prochaine consigne.' : 'Accès à Chrome retiré.' });
    this.save();
    this.emit('agent', this.publicAgent(a));
    return this.publicAgent(a);
  }

  // Change l'autonomie d'un membre, tout de suite si sa session tourne (sinon à son prochain démarrage).
  // Les demandes déjà affichées restent à traiter : le nouveau mode ne vaut que pour les actions suivantes.
  async setAutonomy(id, autonomy) {
    const a = this.notDelivering(this.agentOrThrow(id));
    if (!AUTONOMY.has(autonomy)) throw new Error('Autonomie inconnue.');
    const before = a.autonomy;
    a.autonomy = autonomy;
    a.modeWarning = null;
    const session = this.sessions.get(id) || await this.starting.get(id)?.catch(() => null);
    // Sans session en cours, le mode de l'ancienne session ne dit plus rien : le prochain démarrage applique le nouveau.
    if (!session || this.sessions.get(id) !== session) a.liveMode = null;
    else if (session.setMode) {
      try { await session.setMode(autonomy); } catch (e) {
        a.autonomy = before;
        this.checkMode(a);
        this.save();
        this.emit('agent', this.publicAgent(a));
        throw new Error(`Claude Code n’a pas pu changer le mode de ${a.name} : ${e.message}`);
      }
    }
    this.checkMode(a);
    this.save();
    this.emit('agent', this.publicAgent(a));
    return this.publicAgent(a);
  }

  async resume(id) {
    return this.talk(id, 'Reprends ta mission là où tu t’étais arrêté.', undefined, 'reprise');
  }

  // ---------- Ce que le chef a lu ----------
  // Chaque membre compte ses nouvelles (news : fins de tour, blocages, demandes) et ce que le chef en a lu (seenNews).
  // Tenu ici, avec le bureau : le « lu » survit au redémarrage, vaut dans les deux mondes et sur tous les postes.
  markRead(ids) {
    const wanted = new Set((Array.isArray(ids) ? ids : [ids]).map(String));
    const changed = this.data.agents.filter((a) => wanted.has(a.id) && (a.seenNews || 0) < (a.news || 0));
    for (const a of changed) a.seenNews = a.news;
    if (!changed.length) return 0;
    this.save();
    for (const a of changed) this.emit('agent', this.publicAgent(a));
    return changed.length;
  }

  // ---------- La veille ----------
  // Une session au repos depuis une heure se ferme, avec tout ce que claude avait lancé (serveur de développement,
  // navigateur de test…) : rien ne reste en mémoire. Sa conversation est gardée, la prochaine consigne la reprend.
  // Jamais pendant un tour, une demande, une pause café, une livraison ou un départ.
  canSleep(a, now = Date.now()) {
    const s = this.sessions.get(a.id);
    if (!s || this.starting.has(a.id) || this.releasing.has(a.id) || this.delivering.has(a.worktreeId)) return false;
    if (!['done', 'idle', 'error'].includes(a.state) || a.compacting) return false;
    if (s.isTurnActive?.() || s.pendingIds?.().length) return false;
    return now - Math.max(a.stoppedAt || 0, a.context?.at || 0, a.turnAt || 0) >= SLEEP_AFTER;
  }

  async sleepIdle(now = Date.now()) {
    if (this.closing) return [];
    const slept = [];
    for (const a of this.data.agents.filter((x) => this.canSleep(x, now))) {
      if (await this.putToSleep(a, 'Mis en veille après une heure sans activité')) slept.push(a.name);
    }
    return slept;
  }

  // Ferme la session d'un membre et arrête ce qu'elle a lancé. why : la raison, pour son journal.
  async putToSleep(a, why) {
    const s = this.sessions.get(a.id);
    if (!s || !this.data.agents.includes(a)) return false;
    // Retirée d'abord : ce que la session dit en se fermant ne compte plus.
    this.sessions.delete(a.id);
    a.compacting = false;
    await Promise.resolve(s.closeTree ? s.closeTree() : s.closeAndWait ? s.closeAndWait() : s.close()).catch(() => {});
    if (!this.data.agents.includes(a)) return true;
    this.note(a, { kind: 'info', text: `${why} : sa session est fermée, avec ce qu’elle avait lancé. Ta prochaine consigne la reprend.` });
    this.save();
    this.emit('agent', this.publicAgent(a));
    return true;
  }

  // ---------- Son contexte : la pause café, repartir à neuf ----------
  // Seulement au repos : ni tour en cours, ni demande, ni consigne en file, ni pause café déjà commencée.
  assertResting(a, what) {
    const session = this.sessions.get(a.id);
    if (a.state === 'working' || a.state === 'waiting' || a.compacting || this.starting.has(a.id) || session?.isTurnActive?.()) {
      throw new Error(`${a.name} est en plein travail : attends qu’il ait fini, ou mets-le en pause, pour ${what}.`);
    }
  }

  // La pause café : son contexte se remplit, Claude Code résume sa conversation (/compact) pour le vider. C'est un
  // tour sans outil, qui coûte un résumé ; son état et son compte rendu ne changent pas, le journal dit ce qu'elle a
  // libéré. Une consigne envoyée pendant la pause attend qu'elle finisse.
  async compact(id) {
    const a = this.notDelivering(this.agentOrThrow(id));
    if (a.compacting) return this.publicAgent(a);
    this.assertResting(a, 'faire une pause café');
    let session = this.sessions.get(id);
    // Une vraie conversation se reprend ; une simulée (perdue au redémarrage du bureau) se rouvre simplement.
    const reopen = resumeId(a) || (a.mode !== 'real' && a.sessionId);
    if (!session && !reopen) throw new Error(`${a.name} n’a pas de conversation à résumer : sa prochaine consigne en ouvrira une nouvelle.`);
    if (a.mode === 'real' || this.mode === 'real') this.notBlocked(a.role);
    try {
      session ??= await this.startSession(a, { resume: resumeId(a) });
    } catch (e) {
      if (e.kind) this.onSessionEvent(id, { type: 'error', message: e.message, kind: e.kind, checked: e.checked, report: null });
      throw e;
    }
    if (!this.data.agents.includes(a)) throw new Error('Ce membre a quitté son poste.');
    if (!session.compact?.()) throw new Error(`${a.name} ne peut pas faire de pause café pour l’instant : réessaie dans un moment.`);
    a.compacting = true;
    this.note(a, { kind: 'info', text: 'Pause café : il résume sa conversation pour libérer son contexte.' });
    this.save();
    this.emit('agent', this.publicAgent(a));
    return this.publicAgent(a);
  }

  // Repartir à neuf : sa conversation est devenue trop longue. Sa session se ferme et sa prochaine consigne ouvre une
  // nouvelle conversation, qui commence par son dernier compte rendu et sa liste de tâches (handoffPrompt). Rien
  // n'est consommé d'ici là. Le journal du Bureau reste entier.
  async freshStart(id) {
    const a = this.notDelivering(this.agentOrThrow(id));
    this.assertResting(a, 'repartir à neuf');
    const session = this.sessions.get(id);
    if (session) {
      this.sessions.delete(id);
      await Promise.resolve(session.closeAndWait ? session.closeAndWait() : session.close()).catch(() => {});
    }
    // Repartir à neuf deux fois de suite garde le fil de la première fois.
    if (!a.handoff) a.handoff = { report: a.report || a.summary || null, todos: (a.todos || []).map((t) => ({ text: t.text, status: t.status })) };
    Object.assign(a, { sessionId: null, sessionTotal: 0, context: null, liveMode: null });
    a.compacting = false;
    this.note(a, { kind: 'info', text: 'Repart à neuf : ta prochaine consigne ouvrira une nouvelle conversation, qui commencera par son dernier compte rendu et sa liste de tâches.' });
    this.save();
    this.emit('agent', this.publicAgent(a));
    return this.publicAgent(a);
  }

  // ---------- Fin d'un poste : libérer un membre, supprimer un worktree, débrancher un projet ----------
  // Rien n'est supprimé sans accord explicite. force : tout ce que contient le dossier (changements non commités,
  // état illisible, fichiers ignorés comme .env, commits sur aucune branche, sous-modules). forceBranch : commits
  // de la branche ni poussés ni fusionnés. La branche de base du projet n'est jamais supprimée.
  checkRemoval(st, opts, label, branch) {
    if (!opts.removeWorktree) return;
    if (st.locked) throw new Error(`${label} est verrouillé (git worktree lock) : déverrouille-le d’abord.`);
    if (!opts.force) {
      const s = (n) => (n > 1 ? 's' : '');
      const risks = [
        st.exists && st.files == null && 'son état n’a pas pu être lu',
        st.files > 0 && `${st.files} changement${s(st.files)} non commité${s(st.files)}`,
        st.exists && st.ignored == null && 'ses fichiers ignorés n’ont pas pu être listés',
        st.ignored > 0 && `${st.ignored} fichier${s(st.ignored)} ignoré${s(st.ignored)} par git (${(st.ignoredSample || []).join(', ')})`,
        st.strayCommits == null && 'ses commits n’ont pas pu être vérifiés',
        st.strayCommits > 0 && `${st.strayCommits} commit${s(st.strayCommits)} sur aucune branche (HEAD détachée)`,
        st.submodules && 'des sous-modules',
      ].filter(Boolean);
      if (risks.length) throw new Error(`${label} contient ${risks.join(', ')} : coche « Supprimer quand même » pour les perdre.`);
    }
    if (opts.deleteBranch && st.isBase) throw new Error(`La branche ${branch} est la branche de base du projet : elle n’est jamais supprimée.`);
    if (opts.deleteBranch && st.branchExists && !st.canDeleteBranch && !opts.forceBranch) {
      throw new Error(`La branche ${branch} contient ${st.unpushed ?? 'des'} commit${st.unpushed === 1 ? '' : 's'} ni poussé${st.unpushed === 1 ? '' : 's'} ni fusionné${st.unpushed === 1 ? '' : 's'} : coche « Supprimer quand même » pour la supprimer.`);
    }
  }

  // Supprime le dossier puis, si demandé, la branche. L'état est relu juste avant (la session vient de s'arrêter et
  // a pu écrire entre-temps) : s'il a changé, rien n'est supprimé et le chef est prévenu.
  async removePost(project, { worktreePath, branch }, opts) {
    const out = { worktreeRemoved: false, branchDeleted: false, warning: null };
    let st = await git.worktreeState(project.path, { worktreePath, branch, base: project.base });
    try { this.checkRemoval(st, opts, 'Le worktree', branch); } catch (e) {
      out.warning = `Rien n’a été supprimé : le worktree a changé depuis l’affichage. ${e.message}`;
      return out;
    }
    // expected : « Supprimer quand même » ne vaut que pour les changements que le chef a vus.
    if (opts.force && opts.expected !== undefined && (st.changesKey ?? null) !== opts.expected) {
      out.warning = 'Rien n’a été supprimé : son contenu a changé depuis l’affichage (des fichiers ont été écrits entre-temps).';
      return out;
    }
    try {
      const r = await git.removeWorktree(project.path, worktreePath);
      out.worktreeRemoved = r.removed;
      if (r.leftover) out.warning = `Le worktree est retiré, mais le dossier ${r.leftover} n’a pas pu être effacé entièrement : supprime-le à la main.`;
    } catch (e) {
      out.warning = `Le worktree n’a pas pu être supprimé : ${e.message}`;
      return out;
    }
    if (opts.deleteBranch && branch && !st.isBase && (await git.branchExists(project.path, branch))) {
      st = await git.worktreeState(project.path, { worktreePath, branch, base: project.base });
      if (st.isBase) out.warning = `La branche de base ${branch} n’est jamais supprimée.`;
      else if (!st.canDeleteBranch && !opts.forceBranch) out.warning = `La branche ${branch} a été gardée : elle contient des commits ni poussés ni fusionnés.`;
      else {
        try { await git.deleteBranch(project.path, branch); out.branchDeleted = true; } catch (e) { out.warning = `La branche ${branch} n’a pas pu être supprimée : ${e.message}`; }
      }
    }
    // Plus aucun poste : le dossier des worktrees disparaît aussi (seulement s'il est vide).
    await fs.rmdir(git.worktreesFolder(project.path)).catch(() => {});
    return out;
  }

  // Avant de libérer un membre : l'état de son worktree (ce que sa fermeture ferait perdre), les collègues qui y
  // travaillent encore (il ne peut alors pas être fermé), et si son départ viderait la tâche (dernier membre, seul
  // worktree) : elle peut alors être close dans la foulée.
  async releaseInfo(id) {
    const a = this.agentOrThrow(id);
    const task = this.data.tasks.find((t) => t.id === a.taskId);
    const wt = task?.worktrees.find((w) => w.id === a.worktreeId);
    const project = this.data.projects.find((p) => p.id === (wt?.projectId || a.projectId));
    const base = {
      name: a.name, branch: wt?.branch || a.branch, worktreePath: wt?.path || a.worktreePath, taskName: task?.name || null, projectName: project?.name || null,
      mates: this.membersOf(a.worktreeId).filter((x) => x.id !== id).map((x) => x.name), inTask: !!wt,
      lastOfTask: !!task && !this.data.agents.some((x) => x.id !== id && x.taskId === task.id), onlyWorktree: !!wt && task.worktrees.length === 1,
      delivering: this.delivering.has(a.worktreeId),
    };
    // Le référent n'a pas de worktree : seul son dossier de notes part avec lui ; ses recrues restent.
    if (this.supervises(a)) return { ...base, noWorktree: true, recruits: this.data.agents.filter((x) => x.leadId === a.id).map((x) => x.name) };
    // Le relecteur et l'enquêteur ne font que lire : rien à fermer en partant.
    if (a.kind === 'relecteur' || a.kind === 'enqueteur') return { ...base, noWorktree: true, watcher: a.kind, recruits: [] };
    if (!wt) return { ...base, failed: true, error: 'ce worktree ne fait plus partie de la tâche' };
    if (!project) return { ...base, failed: true, error: 'son projet a été débranché' };
    try {
      return { ...(await git.worktreeState(project.path, { worktreePath: wt.path, branch: wt.branch, base: project.base })), ...base };
    } catch (e) {
      return { ...base, failed: true, error: e.message };
    }
  }

  // Un membre quitte son poste : sa session s'arrête (on attend la fin de claude.exe, qui ne doit plus tenir le
  // dossier). Son worktree appartient à la tâche et reste en place, avec le travail des autres membres, sauf si le
  // chef le ferme (options.removeWorktree, seulement si personne d'autre n'y travaille) : il quitte alors la tâche et
  // son dossier est supprimé, avec sa branche si demandé (deleteBranch). Mêmes garde-fous que « Retirer » (force,
  // forceBranch) ; options.expected : empreinte des changements que le chef accepte de perdre. S'ils ont changé
  // pendant que la session se fermait, rien n'est supprimé. options.closeTask : la tâche, vide après son départ et la
  // fermeture de son seul worktree, est close ensuite.
  async release(id, options = {}) {
    const a = this.notDelivering(this.agentOrThrow(id));
    if (this.releasing.has(id)) throw new Error(`${a.name} est déjà en train de quitter son poste.`);
    const opts = { removeWorktree: !!options.removeWorktree };
    Object.assign(opts, { force: opts.removeWorktree && !!options.force, deleteBranch: opts.removeWorktree && !!options.deleteBranch });
    opts.forceBranch = opts.deleteBranch && !!options.forceBranch;
    if (opts.force && typeof options.expected === 'string') opts.expected = options.expected;
    const task = this.data.tasks.find((t) => t.id === a.taskId);
    const wt = task?.worktrees.find((w) => w.id === a.worktreeId);
    const project = wt && this.data.projects.find((p) => p.id === wt.projectId);
    const closeTask = opts.removeWorktree && !!options.closeTask;
    let held = null;
    if (opts.removeWorktree) {
      if (!wt) throw new Error('Ce worktree ne fait plus partie de la tâche.');
      if (!project) throw new Error('Le projet de ce worktree a été débranché.');
      const mates = () => this.membersOf(wt.id).filter((x) => x.id !== id);
      const check = () => {
        const m = mates();
        if (m.length) throw new Error(`${andList(m.map((x) => x.name))} ${m.length > 1 ? 'travaillent' : 'travaille'} encore dans ce worktree : il ne peut pas être fermé.`);
        if (this.releasing.has(`wt:${wt.id}`)) throw new Error('Ce worktree est déjà en cours de retrait.');
        if (closeTask && this.data.agents.some((x) => x.id !== id && x.taskId === task.id)) throw new Error('D’autres membres travaillent sur cette tâche : elle ne peut pas être close.');
        if (closeTask && task.worktrees.length > 1) throw new Error('Cette tâche a d’autres worktrees : clos-la depuis son panneau.');
      };
      check();
      const st = await git.worktreeState(project.path, { worktreePath: wt.path, branch: wt.branch, base: project.base });
      this.checkRemoval(st, opts, 'Ce worktree', wt.branch);
      // Tout a pu changer pendant la lecture de git (livraison, recrutement, autre départ).
      this.notDelivering(this.agentOrThrow(id));
      if (this.releasing.has(id)) throw new Error(`${a.name} est déjà en train de quitter son poste.`);
      check();
      // Pendant la fermeture, personne ne peut être recruté dans ce worktree ni reprendre sa branche.
      held = [`wt:${wt.id}`, `${wt.projectId}:branch:${String(wt.branch).toLowerCase()}`];
      this.releasing.add(held[0]);
      this.reserved.add(held[1]);
    }
    this.releasing.add(id);
    try {
      const session = this.sessions.get(id);
      this.sessions.delete(id);
      const starting = this.starting.get(id);
      // Une session en train de démarrer s'arrête d'elle-même (le membre n'est plus là), et au cas où on la ferme.
      starting?.then((s) => s?.close(), () => {});
      this.data.agents = this.data.agents.filter((x) => x.id !== id);
      this.save();
      this.emit('agent-removed', id);
      if (a.leadId) this.tellLead(a, `${a.name} a quitté son poste à la demande du chef.`);
      clearTimeout(this.leadTimers.get(id));
      this.leadTimers.delete(id);
      this.leadNews.delete(id);
      if (session) await Promise.resolve(session.closeAndWait ? session.closeAndWait() : session.close()).catch(() => {});
      const late = await starting?.catch(() => null);
      // Worktree à fermer : claude.exe ne doit plus tenir le dossier (Windows refuserait de le supprimer).
      if (held && late?.closeAndWait) await late.closeAndWait().catch(() => {});
      // Sa conversation part avec lui, et le dossier de notes du référent aussi (claude.exe ne le tient plus). Ce qu'il
      // a fait reste dans l'archive de la tâche : sa fiche, et sa conversation si les archives en gardent.
      this.lastSaid.delete(id);
      if (task && this.data.tasks.includes(task)) await this.archiveMember(task, a);
      await this.journal.remove(id);
      if (a.kind === 'relecteur') await this.relectureLeft(a, late || session);
      if (a.kind === 'enqueteur') await this.supportLeft?.(a, late || session);
      if (this.supervises(a)) {
        if (late?.closeAndWait) await late.closeAndWait().catch(() => {});
        await fs.rm(this.leadHome(a.taskId), { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
      }
      const out = {
        name: a.name, branch: a.branch, worktreePath: a.worktreePath, taskName: task?.name || null, others: this.membersOf(a.worktreeId).map((x) => x.name), noWorktree: this.supervises(a),
        detached: false, worktreeRemoved: false, branchDeleted: false, taskClosed: false, warning: null,
      };
      if (!held) return out;
      // L'état du worktree est relu juste avant la suppression : la session a pu écrire en se fermant. Le membre est
      // déjà parti : un incident ici devient un avertissement.
      try { Object.assign(out, await this.detachWorktree(task, wt, project, opts)); } catch (e) { out.warning = `Le worktree n’a pas pu être fermé : ${e.message}.`; }
      if (!out.detached) out.warning = `${out.warning || 'Le worktree n’a pas été supprimé.'} Il reste dans la tâche : tu peux le retirer depuis son panneau.`;
      if (!closeTask) return out;
      if (!out.detached) { out.warning += ' La tâche reste ouverte.'; return out; }
      // La clôture refuse tant qu'un retrait de worktree est en cours : celui-ci est terminé.
      this.releasing.delete(held[0]);
      this.reserved.delete(held[1]);
      held = null;
      try {
        await this.closeTask(task.id, { releaseMembers: [], removeCleanWorktrees: false });
        out.taskClosed = true;
      } catch (e) {
        out.warning = `La tâche « ${task.name} » n’a pas été close : ${e.message}`;
      }
      return out;
    } finally {
      this.releasing.delete(id);
      if (held) { this.releasing.delete(held[0]); this.reserved.delete(held[1]); }
    }
  }

  // Le dossier sert-il encore à une tâche ou à un membre ?
  inUse(p) {
    return this.data.tasks.some((t) => t.worktrees.some((w) => git.samePath(w.path, p))) || this.data.agents.some((m) => git.samePath(m.worktreePath, p));
  }

  // Worktrees du dossier du bureau qu'aucune tâche n'utilise (laissés par des tâches closes ou des dépôts retirés).
  async keptWorktrees(project) {
    const folder = git.worktreesFolder(project.path);
    const list = await git.worktrees(project.path).catch(() => []);
    const kept = [];
    for (const w of list) {
      if (!git.isInside(folder, w.path) || this.inUse(w.path)) continue;
      const st = await git.worktreeState(project.path, { worktreePath: w.path, branch: w.branch, base: project.base });
      kept.push({ path: w.path, branch: w.branch || null, ...st });
    }
    return kept;
  }

  // ---------- Processus des projets : lancer, voir le résultat, arrêter ----------
  // Lieux où un processus peut tourner : worktrees des tâches, dépôt principal de chaque projet, worktrees conservés.
  // world : seulement ceux d'un monde (sinon tous).
  async processPlaces(world = null) {
    const places = [];
    const here = (x) => !world || worldOf(x) === world;
    for (const t of this.data.tasks.filter(here)) {
      for (const w of t.worktrees) {
        places.push({ key: `w:${w.id}`, kind: 'task', projectId: w.projectId, worktreeId: w.id, taskId: t.id, taskName: t.name, taskColor: t.color, path: w.path, branch: w.branch, members: this.membersOf(w.id).map((a) => ({ id: a.id, name: a.name, state: a.state })) });
      }
    }
    for (const p of this.data.projects.filter(here)) {
      places.push({ key: `p:${p.id}`, kind: 'project', projectId: p.id, path: p.path, branch: (await git.currentBranch(p.path).catch(() => null)) || null });
      const folder = git.worktreesFolder(p.path);
      for (const k of (await git.worktrees(p.path).catch(() => [])).filter((w) => git.isInside(folder, w.path) && !this.inUse(w.path))) {
        places.push({ key: `k:${p.id}:${path.basename(k.path)}`, kind: 'kept', projectId: p.id, path: k.path, branch: k.branch || null });
      }
    }
    return places;
  }

  // Ce qui tourne : processus lancés par le Bureau, et ceux découverts (lancés par un membre ou à la main) qui
  // écoutent sur un port, rattachés à leur lieu. scan : fonction de relevé (remplacée dans les tests). world : ne
  // montrer que les lieux (et les processus) d'un monde.
  async processesOverview({ scan, world } = {}) {
    if (typeof scan !== 'function') scan = processes.scanSystem;
    world = world == null ? null : checkWorld(world);
    const places = await this.processPlaces(world);
    const [withScripts, snap] = await Promise.all([
      Promise.all(places.map(async (pl) => ({ ...pl, ...(await processes.scriptsOf(pl.path)) }))),
      scan().then((s) => ({ s }), (e) => ({ error: e.message })),
    ]);
    let discovered = [];
    const ports = new Map();
    if (snap.s) {
      // Sessions des membres : ce qu'elles lancent leur est attribué. Le Bureau lui-même n'est jamais montré.
      const owners = new Map();
      for (const [agentId, s] of this.sessions) {
        const pid = s.pid?.();
        const a = this.data.agents.find((x) => x.id === agentId);
        if (pid && a) owners.set(pid, { agentId, name: a.name, placeKey: a.worktreeId ? `w:${a.worktreeId}` : null });
      }
      const running = this.runner.runningPids();
      const launched = new Map(this.runner.list().filter((m) => m.status === 'running').map((m) => [m.pid, m.placeKey]));
      for (const g of processes.attribute(snap.s, places, { owners, launched, ignore: new Set([process.pid]) })) {
        // Un serveur lancé par le Bureau : ses ports vont à son entrée, pas à une ligne de plus.
        const mine = g.pids.find((pid) => running.has(pid));
        if (mine) { ports.set(mine, g.ports); continue; }
        const place = places.find((pl) => pl.key === g.placeKey);
        // Lancé par un membre d'un autre monde (rattaché à son worktree, absent d'ici) : pas montré.
        if (world && !place) continue;
        discovered.push({ id: `d:${g.key}`, key: g.key, pid: g.pid, start: g.start, placeKey: g.placeKey, member: g.member, ports: g.ports, command: processes.shortCommand(g.cmd, place?.path), name: g.name });
      }
      this.discovered = new Map(discovered.map((d) => [d.id, d]));
    }
    const keys = new Set(places.map((pl) => pl.key));
    const managed = this.runner.list().filter((m) => !world || keys.has(m.placeKey)).map((m) => ({ ...m, ports: ports.get(m.pid) || [] }));
    return { at: Date.now(), places: withScripts, managed, discovered, scanError: snap.error || null };
  }

  // Lance un script du package.json (script) ou une commande (command) dans un lieu. preview : l'aperçu s'ouvrira
  // dès que le serveur annonce son adresse.
  async startProcess(placeKey, { script, command, preview = false } = {}) {
    const place = (await this.processPlaces()).find((pl) => pl.key === placeKey);
    if (!place) throw new Error('Ce dossier ne fait plus partie du bureau.');
    if (!existsSync(place.path)) throw new Error(`Le dossier est introuvable : ${place.path}`);
    let cmd;
    if (script) {
      const { manager, scripts } = await processes.scriptsOf(place.path);
      if (!scripts.some((s) => s.name === script)) throw new Error(`Le script « ${script} » n’existe pas dans le package.json.`);
      cmd = manager === 'yarn' ? `yarn ${script}` : `${manager} run ${script}`;
    } else {
      cmd = String(command || '').trim();
      if (!cmd) throw new Error('Choisis un script ou écris une commande.');
      if (cmd.length > 500 || /[\r\n]/.test(cmd)) throw new Error('Une seule commande, sur une ligne.');
    }
    return this.runner.start({ placeKey, cwd: place.path, command: cmd, label: cmd, preview: !!preview });
  }

  // Arrête un processus lancé par le Bureau, ou un processus découvert (relu juste avant : on n'arrête que
  // celui qui a été montré, jamais un autre qui aurait repris son numéro).
  async stopProcess(id, { scan } = {}) {
    if (this.runner.get(id)) return this.runner.stop(id);
    const shown = this.discovered?.get(id);
    if (!shown) throw new Error('Ce processus n’est plus connu : actualise la liste.');
    const now = await this.processesOverview({ scan });
    const still = now.discovered.find((d) => d.id === id);
    if (!still) return { stopped: false, gone: true };
    await processes.killTree(still.pid);
    return { stopped: true };
  }

  processLogs(id, since = 0) { return this.runner.logs(id, Number(since) || 0); }
  forgetProcess(id) { this.runner.forget(id); return true; }

  // ---------- Suivi des branches : tous les worktrees, par rapport à la branche principale, et leurs PR ----------
  // runGh : remplacé dans les tests (aucun appel à GitHub). world : seulement les projets d'un monde.
  async worktreesOverview({ runGh, world } = {}) {
    if (typeof runGh !== 'function') runGh = undefined;
    world = world == null ? null : checkWorld(world);
    const gh = runGh ? { installed: true, loggedIn: true } : await delivery.ghStatus();
    const projects = await Promise.all(this.data.projects.filter((p) => !world || worldOf(p) === world).map((p) => this.projectTracking(p, gh, runGh)));
    return { at: Date.now(), gh, projects };
  }

  async projectTracking(p, gh, runGh) {
    const brief = (a) => ({ id: a.id, name: a.name, state: a.state });
    const remoteUrl = (await git.git(p.path, ['remote', 'get-url', 'origin']).catch(() => ''))?.trim() || null;
    const isGitHub = !!remoteUrl && /github\.com[:/]/i.test(remoteUrl);
    // Worktrees des tâches, puis ceux laissés par des tâches closes (dans le dossier des worktrees du bureau).
    const inTasks = this.data.tasks.flatMap((t) => t.worktrees.filter((w) => w.projectId === p.id).map((w) => ({ t, w })));
    const folder = git.worktreesFolder(p.path);
    const kept = (await git.worktrees(p.path).catch(() => [])).filter((w) => git.isInside(folder, w.path) && !this.inUse(w.path));
    const [prs, base] = await Promise.all([
      isGitHub && gh.loggedIn ? tracking.listPrs(p.path, runGh ? { runGh } : {}).catch((e) => ({ error: e.message })) : null,
      tracking.baseStatus(p.path, p.base),
    ]);
    const prList = Array.isArray(prs) ? prs : [];
    const track = (worktreePath, branch) => tracking.branchTrack(p.path, { worktreePath, branch, base: p.base }).catch(() => ({ failed: true }));
    const rows = await Promise.all([
      ...inTasks.map(async ({ t, w }) => ({
        kind: 'task', worktreeId: w.id, taskId: t.id, taskName: t.name, taskColor: t.color, path: w.path, branch: w.branch,
        members: this.membersOf(w.id).map(brief), delivering: this.delivering.has(w.id), ...(await track(w.path, w.branch)),
      })),
      ...kept.map(async (k) => ({ kind: 'kept', path: k.path, branch: k.branch || null, members: [], ...(await track(k.path, k.branch)) })),
    ]);
    for (const r of rows) {
      r.pr = r.branch ? tracking.prForBranch(prList, r.branch) : null;
      if (r.pr?.url) this.prLinks.set(`${p.id}#${r.pr.number}`, r.pr.url);
      // La PR trouvée devient celle du worktree (fiche des membres, panneau de la tâche), avec son état à jour.
      const found = r.kind === 'task' && r.pr?.url ? this.findWorktree(r.worktreeId) : null;
      if (found && (found.wt.pr?.url !== r.pr.url || found.wt.pr?.state !== r.pr.state || !!found.wt.pr?.isDraft !== r.pr.isDraft)) this.setPr(found.task, found.wt, r.pr);
    }
    return {
      id: p.id, name: p.name, color: p.color, base: p.base, path: p.path, remote: delivery.maskUrl(remoteUrl), isGitHub,
      prError: prs && !Array.isArray(prs) ? prs.error : null, baseStatus: base, rows,
    };
  }

  // Récupère les nouveautés du remote d'un projet (git fetch), puis relit son suivi.
  async fetchProject(projectId, { runGh } = {}) {
    const p = this.projectOrThrow(projectId);
    try { await tracking.fetchRemote(p.path); } catch (e) { throw new Error(`Récupération impossible depuis le remote de ${p.name} : ${String(e.message).split('\n').slice(-3).join(' ')}`); }
    if (typeof runGh !== 'function') runGh = undefined;
    const gh = runGh ? { installed: true, loggedIn: true } : await delivery.ghStatus();
    return this.projectTracking(p, gh, runGh);
  }

  // Ouvre une PR vue dans le suivi (adresse GitHub vérifiée, relevée par le cœur, jamais fournie par l'interface).
  openTrackedPr(projectId, number) {
    const url = this.prLinks.get(`${projectId}#${Number(number)}`);
    if (!url || !PR_URL.test(url)) throw new Error('Cette pull request n’est plus connue : actualise le suivi.');
    if (process.platform === 'win32') return this.launch('explorer.exe', [url]);
    return this.launch(process.platform === 'darwin' ? 'open' : 'xdg-open', [url]);
  }

  async projectInfo(projectId) {
    const project = this.projectOrThrow(projectId);
    const members = this.data.agents.filter((a) => a.projectId === projectId).map((a) => ({ id: a.id, name: a.name, branch: a.branch, state: a.state, taskId: a.taskId }));
    const tasks = this.data.tasks.filter((t) => t.worktrees.some((w) => w.projectId === projectId)).map((t) => {
      const w = t.worktrees.find((x) => x.projectId === projectId);
      return { id: t.id, name: t.name, color: t.color, branch: w.branch, path: w.path, members: this.membersOf(w.id).map((a) => ({ id: a.id, name: a.name, state: a.state })) };
    });
    return { id: project.id, name: project.name, path: project.path, base: project.base, color: project.color, tasks, members, kept: await this.keptWorktrees(project) };
  }

  // Supprime un worktree conservé (jamais celui d'une tâche, jamais hors du dossier du bureau).
  async removeWorktree(projectId, worktreePath, options = {}) {
    const project = this.projectOrThrow(projectId);
    const w = (await this.keptWorktrees(project)).find((k) => git.samePath(k.path, String(worktreePath || '')));
    if (!w) throw new Error('Ce worktree n’est plus disponible (déjà supprimé, ou repris par une tâche).');
    const key = `wt:${path.resolve(w.path).toLowerCase()}`;
    const branchKey = w.branch ? `${projectId}:branch:${w.branch.toLowerCase()}` : null;
    if (this.releasing.has(key) || (branchKey && this.reserved.has(branchKey))) throw new Error('Ce worktree est déjà en cours de suppression ou de reprise.');
    const opts = { removeWorktree: true, deleteBranch: !!options.deleteBranch, force: !!options.force, forceBranch: !!options.forceBranch };
    this.checkRemoval(w, opts, 'Ce worktree', w.branch);
    // Pendant la suppression, aucune tâche ne peut reprendre cette branche (ce qui reprendrait ce dossier).
    this.releasing.add(key);
    if (branchKey) this.reserved.add(branchKey);
    try {
      if (this.inUse(w.path)) throw new Error('Ce worktree vient d’être repris par une tâche.');
      return await this.removePost(project, { worktreePath: w.path, branch: w.branch }, opts);
    } finally {
      this.releasing.delete(key);
      if (branchKey) this.reserved.delete(branchKey);
    }
  }

  // Ce qui empêche une suppression « propre » (sans accord explicite), en quelques mots.
  removalRisks(st) {
    try { this.checkRemoval(st, { removeWorktree: true }, 'x', ''); return null; } catch (e) {
      return e.message.replace(/^x (contient|est) /, '').replace(/ : coche.*$|: déverrouille.*$/, '').trim();
    }
  }

  // Retire un projet du bureau. Les membres qui travaillent dans ses worktrees sont libérés, et ses worktrees
  // quittent leurs tâches (supprimés s'ils sont propres et si le chef l'a demandé). Le dépôt et ses branches
  // ne sont jamais touchés. releaseMembers : la liste des membres que le chef a vus (ou true) ; si elle a changé, refus.
  async removeProject(projectId, options = {}) {
    const project = this.projectOrThrow(projectId);
    const members = this.data.agents.filter((a) => a.projectId === projectId);
    const owned = () => this.data.tasks.flatMap((task) => task.worktrees.filter((w) => w.projectId === projectId).map((w) => ({ task, w })));
    if (this.closingProjects.has(projectId)) throw new Error('Ce projet est déjà en train d’être débranché.');
    if (members.some((a) => this.releasing.has(a.id)) || owned().some(({ w }) => this.delivering.has(w.id) || this.releasing.has(`wt:${w.id}`))) {
      throw new Error('Une livraison, un départ ou un retrait de worktree est en cours dans ce projet : attends qu’il soit terminé.');
    }
    if ([...this.reserved].some((k) => k.startsWith(`${projectId}:`))) throw new Error('Une création ou une suppression de worktree est en cours dans ce projet : attends qu’elle soit terminée.');
    if (members.length && !options.releaseMembers) throw new Error(`Ce projet a encore ${members.length} membre${members.length > 1 ? 's' : ''} : confirme ${members.length > 1 ? 'leur' : 'son'} départ pour le débrancher.`);
    if (Array.isArray(options.releaseMembers)) {
      const shown = new Set(options.releaseMembers);
      if (members.length !== shown.size || members.some((a) => !shown.has(a.id))) throw new Error('La liste des membres a changé : relis-la avant de débrancher.');
    }
    const clean = !!options.removeCleanWorktrees;
    const out = { name: project.name, released: [], removedWorktrees: [], keptWorktrees: [], tasks: [] };
    const handled = new Set(); // worktrees des tâches déjà traités : ils ne sont pas recomptés comme « conservés »
    this.closingProjects.add(projectId);
    try {
      for (const a of members) {
        await this.release(a.id);
        out.released.push(a.name);
      }
      for (const { task, w } of owned()) {
        handled.add(path.resolve(w.path).toLowerCase());
        if (clean) {
          const st = await git.worktreeState(project.path, { worktreePath: w.path, branch: w.branch, base: project.base });
          const risk = this.removalRisks(st);
          if (risk) out.keptWorktrees.push({ path: w.path, reason: risk });
          else {
            const r = await this.removePost(project, { worktreePath: w.path, branch: w.branch }, { removeWorktree: true });
            if (r.worktreeRemoved) out.removedWorktrees.push(w.path); else out.keptWorktrees.push({ path: w.path, reason: r.warning || 'non supprimé' });
          }
        }
        task.worktrees = task.worktrees.filter((x) => x !== w);
        if (!out.tasks.includes(task.name)) out.tasks.push(task.name);
        this.emitTask(task);
      }
      if (clean) {
        for (const w of await this.keptWorktrees(project)) {
          if (handled.has(path.resolve(w.path).toLowerCase())) continue;
          const risk = this.removalRisks(w);
          if (risk) { out.keptWorktrees.push({ path: w.path, reason: risk }); continue; }
          const r = await this.removePost(project, { worktreePath: w.path, branch: w.branch }, { removeWorktree: true });
          if (r.worktreeRemoved) out.removedWorktrees.push(w.path); else out.keptWorktrees.push({ path: w.path, reason: r.warning || 'non supprimé' });
        }
      }
      // Dernière vérification : aucun membre ni recrutement n'est apparu pendant le débranchement.
      if (this.data.agents.some((a) => a.projectId === projectId) || [...this.reserved].some((k) => k.startsWith(`${projectId}:`))) {
        throw new Error('Un membre a rejoint ce projet pendant le débranchement : recommence.');
      }
      this.data.projects = this.data.projects.filter((p) => p.id !== projectId);
      this.save();
      this.emit('project-removed', projectId);
      return out;
    } finally {
      this.closingProjects.delete(projectId);
    }
  }

  // ---------- Livraison d'un worktree ----------
  // Un worktree se livre en entier : le travail de tous ses membres part dans le même commit, sur sa branche.
  // Le récapitulatif reprend la tâche, son brief, les missions des membres et les PR des autres dépôts de la tâche.
  deliveryTarget(worktreeId) {
    const found = this.findWorktree(worktreeId);
    if (!found) throw new Error('Ce worktree ne fait plus partie d’aucune tâche.');
    const { task, wt } = found;
    const project = this.projectOrThrow(wt.projectId);
    const projectName = (id) => this.data.projects.find((p) => p.id === id)?.name || 'dépôt';
    const target = {
      worktreePath: wt.path, branch: wt.branch, taskName: task.name, brief: task.brief || '',
      members: this.membersOf(wt.id).map((a) => ({ name: a.name, mission: a.mission, summary: a.summary, report: a.report, mode: a.mode, role: a.role })),
      siblings: task.worktrees.filter((w) => w.id !== wt.id).map((w) => ({ project: projectName(w.projectId), branch: w.branch, pr: w.pr || null })),
    };
    return { task, wt, project, target };
  }

  // Une PR trouvée ou créée devient celle du worktree : elle s'affiche dans la tâche et sur la fiche de ses membres.
  setPr(task, wt, pr) {
    wt.pr = { url: pr.url, number: pr.number, state: pr.state, isDraft: !!pr.isDraft };
    this.save();
    this.emitTask(task);
    for (const a of this.membersOf(wt.id)) this.emit('agent', this.publicAgent(a));
  }

  // Livraison : récapitulatif (fichiers, commits, remote, PR existante), puis commit / push / PR après confirmation.
  async deliveryInfo(worktreeId) {
    const { task, wt, project, target } = this.deliveryTarget(worktreeId);
    const info = await delivery.inspect(target, project);
    const known = info.pr || info.lastPr;
    if (known && PR_URL.test(known.url || '') && known.url !== wt.pr?.url && this.findWorktree(wt.id)) this.setPr(task, wt, known);
    // La relecture de la tâche, vue de ce dépôt : ses remarques (et celles sans dépôt), si elle l'a relu, et si elle
    // porte encore sur ses changements actuels. Un dépôt que la dernière relecture n'a pas couvert n'est pas relu.
    const r = task.review || null;
    const view = relecture.partOf(r, wt.id);
    const part = view?.part || null;
    const ch = part?.sig != null ? await review.changes(wt.path, { base: project.base || 'main', scope: 'branch' }).catch(() => null) : null;
    const relectureState = {
      required: !!project.reviewBeforeDelivery, running: !!this.reviewerOf(task), status: part ? r.status : null, verdict: part ? view.verdict : null, counts: part ? view.counts : null,
      by: (r?.complement?.status === 'running' ? r.complement.by : r?.by) || null, at: r?.at || null, upToDate: part?.sig != null && ch ? relecture.changesSig(ch) === part.sig : null, repos: (r?.parts || []).length,
      missing: Array.isArray(part?.missing) ? part.missing.length : null,
    };
    return { ...info, worktreeId: wt.id, taskName: task.name, projectName: project.name, members: target.members.map((m) => m.name), relecture: relectureState };
  }

  async deliver(worktreeId, options = {}) {
    const { task, wt, project, target } = this.deliveryTarget(worktreeId);
    if (this.delivering.has(wt.id)) throw new Error('Une livraison de ce worktree est déjà en cours.');
    if (this.releasing.has(`wt:${wt.id}`)) throw new Error('Ce worktree est en train d’être retiré de la tâche.');
    const members = this.membersOf(wt.id);
    if (members.some((a) => this.releasing.has(a.id))) throw new Error('Un membre de ce worktree est en train de quitter son poste.');
    const busy = members.filter((a) => a.state === 'working' || a.state === 'waiting' || this.starting.has(a.id) || this.sessions.get(a.id)?.isTurnActive());
    if (busy.length) {
      const many = busy.length > 1;
      throw new Error(`${andList(busy.map((a) => a.name))} ${many ? 'sont' : 'est'} encore au travail dans ce worktree : attends ${many ? 'qu’ils aient' : 'qu’il ait'} fini, ou mets-${many ? 'les' : 'le'} en pause, avant de livrer.`);
    }
    this.delivering.add(wt.id);
    const pr = options.pr ? { title: options.pr.title, body: options.pr.body, base: options.pr.base, draft: !!options.pr.draft } : null;
    const opts = { message: options.message, push: !!options.push || !!pr, pr, expected: options.expected };
    // Les champs d'état ne changent que si rien ne s'est passé pendant la livraison (une session peut encore émettre).
    const settle = (action) => {
      for (const a of this.membersOf(wt.id)) {
        a.action = action;
        if (!['working', 'waiting'].includes(a.state)) Object.assign(a, { state: 'idle', request: null, requests: [] });
        this.emit('agent', this.publicAgent(a));
      }
      this.save();
    };
    try {
      const done = await delivery.deliver(target, project, opts);
      const parts = [done.committed && `commit ${done.committed}`, done.pushed && 'branche poussée', done.pr?.number && `PR #${done.pr.number}`].filter(Boolean);
      if (done.pr && PR_URL.test(done.pr.url || '') && this.findWorktree(wt.id)) this.setPr(task, wt, done.pr);
      settle(parts.length ? `Travail livré : ${parts.join(', ')}` : 'Rien de nouveau à livrer');
      return done;
    } catch (e) {
      if (e.done?.committed || e.done?.pushed) settle(`Livraison partielle : ${[e.done.committed && `commit ${e.done.committed}`, e.done.pushed && 'branche poussée'].filter(Boolean).join(', ')}`);
      throw e;
    } finally {
      this.delivering.delete(wt.id);
      this.emitTask(task);
      this.emit('delivery-end', wt.id);
    }
  }

  // Attend la fin des livraisons en cours (avant de quitter l'application).
  deliveriesDone() {
    if (!this.delivering.size) return Promise.resolve();
    return new Promise((resolve) => {
      const check = () => { if (!this.delivering.size) { this.off('delivery-end', check); resolve(); } };
      this.on('delivery-end', check);
    });
  }

  // id : un membre ou un worktree. Le worktree d'un membre est celui de sa tâche.
  worktreeFor(id) {
    const a = this.data.agents.find((x) => x.id === id);
    if (a) return { wt: this.worktreeOf(a), dir: a.worktreePath };
    const found = this.findWorktree(id);
    if (!found) throw new Error('Poste introuvable.');
    return { wt: found.wt, dir: found.wt.path };
  }

  // Ouvre la pull request du worktree dans le navigateur (seulement une adresse de PR GitHub validée).
  openPr(id) {
    const url = this.worktreeFor(id).wt?.pr?.url;
    if (!url || !PR_URL.test(url)) throw new Error('Aucune pull request à ouvrir.');
    if (process.platform === 'win32') return this.launch('explorer.exe', [url]);
    return this.launch(process.platform === 'darwin' ? 'open' : 'xdg-open', [url]);
  }

  // ---------- Visionneuse du travail d'un poste (membre ou worktree), en lecture seule ----------
  reviewTarget(id) {
    const { wt, dir } = this.worktreeFor(id);
    if (!existsSync(dir)) throw new Error(`Le dossier de ce poste est introuvable : ${dir}`);
    const project = this.data.projects.find((p) => p.id === wt?.projectId);
    return { dir, base: project?.base || 'main' };
  }

  // Les commits de la tâche (absents de la branche de base), du plus ancien au plus récent.
  workCommits(id) {
    const { dir, base } = this.reviewTarget(id);
    return review.commits(dir, { base });
  }

  // Fichiers changés : scope 'branch' (tout le travail depuis la branche de base), 'local' (non commité) ou
  // 'commit' (les fichiers d'un commit).
  workChanges(id, scope = 'branch', commit = null) {
    const { dir, base } = this.reviewTarget(id);
    if (scope === 'commit') return review.commitChanges(dir, commit);
    return review.changes(dir, { base, scope: scope === 'local' ? 'local' : 'branch' });
  }

  // Un fichier : diff (mode 'diff') ou contenu entier (mode 'file'), dans le worktree ou dans un commit.
  workFile(id, file, { scope = 'branch', mode = 'diff', orig = null, untracked = false, commit = null } = {}) {
    const { dir, base } = this.reviewTarget(id);
    const m = mode === 'file' ? 'file' : 'diff';
    if (scope === 'commit') return review.commitFile(dir, file, commit, { mode: m, orig });
    return review.fileView(dir, file, { base, scope: scope === 'local' ? 'local' : 'branch', mode: m, orig, untracked: untracked === true });
  }

  // Tous les fichiers du projet, pour parcourir le code du poste.
  workFiles(id) {
    return review.listFiles(this.reviewTarget(id).dir);
  }

  // Ouvre le worktree dans VS Code, ou un terminal dans ce dossier. Aucun chemin ne passe par cmd.exe.
  async openWork(id) {
    const { dir } = this.worktreeFor(id);
    const code = await this.findVsCode();
    if (!code) throw new Error('VS Code est introuvable sur cette machine.');
    return this.launch(code, [dir]);
  }

  async openTerminal(id) {
    const { dir } = this.worktreeFor(id);
    if (process.platform !== 'win32') return this.launch('x-terminal-emulator', [], dir);
    // Windows Terminal traite « ; » comme un séparateur de commandes : on l'échappe.
    if (await this.launch('wt.exe', ['-d', dir.replace(/;/g, '\\;')])) return true;
    return this.launch('cmd.exe', [], dir);
  }

  findVsCode() {
    if (this.vscode !== undefined) return Promise.resolve(this.vscode);
    return new Promise((resolve) => {
      if (process.platform !== 'win32') { this.vscode = 'code'; return resolve(this.vscode); }
      execFile('where.exe', ['code.cmd'], { windowsHide: true }, (err, stdout) => {
        const cmd = !err && String(stdout).split(/\r?\n/).find(Boolean);
        this.vscode = cmd ? path.join(path.dirname(path.dirname(cmd)), 'Code.exe') : null;
        resolve(this.vscode);
      });
    });
  }

  launch(cmd, args, cwd) {
    return new Promise((resolve) => {
      const child = spawn(cmd, args, { cwd, detached: true, stdio: 'ignore', windowsHide: false });
      child.on('error', () => resolve(false));
      child.on('spawn', () => { child.unref(); resolve(true); });
    });
  }

  // Ferme les sessions et attend la fin de leurs processus claude (tués au-delà d'un court délai), puis sauvegarde.
  async shutdown() {
    this.closing = true;
    clearInterval(this.supportTimer);
    clearInterval(this.sleepTimer);
    clearInterval(this.prTimer);
    clearTimeout(this.prFirst);
    const closeAll = () => {
      const all = [...this.sessions.values()].map((s) => { try { return s.closeAndWait ? s.closeAndWait() : s.close(); } catch { return null; } });
      this.sessions.clear();
      return all;
    };
    // D'abord les sessions en cours (le délai de fermeture de l'application est court), puis celles qui démarraient.
    const first = closeAll();
    await Promise.race([Promise.allSettled([...this.starting.values()]), new Promise((r) => setTimeout(r, 1500))]);
    await Promise.allSettled([...first, ...closeAll()]);
    // Ce que le Bureau a lancé s'arrête avec lui.
    await Promise.all([this.flush(), this.journal.idle(), this.runner.stopAll()]);
    processes.closeScanner();
  }
}

// Méthodes que l'interface a le droit d'appeler (Electron et mode navigateur).
export const PUBLIC_METHODS = new Set([
  'getState', 'refreshAuth', 'refreshUsage',
  'addProject', 'localRepos', 'projectInfo', 'removeWorktree', 'removeProject',
  'createTask', 'updateTask', 'taskInfo', 'addTaskWorktree', 'removeTaskWorktree', 'closeTask', 'talkTask', 'setTaskWait', 'endTaskWait',
  'recruit', 'decide', 'answer', 'talk', 'pause', 'stop', 'resume', 'release', 'releaseInfo', 'setAutonomy', 'setChrome', 'conversation', 'compact', 'freshStart', 'markRead',
  'openWork', 'openTerminal', 'deliveryInfo', 'deliver', 'openPr', 'workCommits', 'workChanges', 'workFile', 'workFiles', 'worktreesOverview', 'fetchProject', 'openTrackedPr',
  'processesOverview', 'startProcess', 'stopProcess', 'processLogs', 'forgetProcess',
  'archivesList', 'archiveGet', 'archiveConversation', 'archiveDelete', 'archivesSettings',
  'skillsState', 'skillsInstalled', 'skillPreview', 'skillImport', 'skillCancel', 'skillRemove', 'skillSetMembers', 'skillSetReview', 'skillView', 'skillRefresh',
  'relectureStart', 'relectureComplete', 'relectureInfo', 'relectureDismiss', 'relectureRestore', 'relectureSend', 'relectureRules', 'relecturesOverview', 'setReviewBeforeDelivery', 'setProjectBase',
  'supportState', 'supportSetup', 'supportForget', 'supportPoll', 'supportSeen', 'supportTickets', 'supportTicket', 'supportAttachment', 'supportAnalyze', 'supportDecide', 'supportNote', 'supportExclusions', 'supportDevPrefill', 'supportTransitions', 'supportTransition',
]);
