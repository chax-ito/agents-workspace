// Une vraie session Claude Code pilotée par l'Agent SDK : prompt en flux (multi-tours), permissions
// renvoyées vers le Bureau via canUseTool, interruption, reprise d'une session existante.
import { randomUUID } from 'node:crypto';
import { spawn, execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { query, createSdkMcpServer, tool, USAGE_LIMIT_ERROR_PREFIXES } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import { describeTool, describeRequest, firstLine, isWithin } from './describe.js';
import { sessionEnv } from './claude.js';
import { systemPrompt as relecturePrompt } from './relecture.js';
import { systemPrompt as enquetePrompt } from './support.js';
import { killTree } from './processes.js';

export const MODELS = { senior: 'claude-opus-5-5', poly: 'claude-sonnet-5-5', junior: 'claude-haiku-5-5' };
// Autonomie choisie par le chef → mode de permission de Claude Code. « auto » : un classificateur de Claude Code
// autorise les actions sûres et ne renvoie au chef (canUseTool) que celles dont il doute. Jamais bypassPermissions.
export const MODES = { ask: 'default', edits: 'acceptEdits', plan: 'plan', auto: 'auto' };
const REPORT_MAX = 20000;
// Taille de conversation à laquelle Claude Code la résume de lui-même (réglage autoCompactWindow, en tokens). Par
// défaut, c'est toute la fenêtre du modèle (un million de tokens) : un membre qui garde sa conversation des jours
// relit des centaines de milliers de tokens à chaque action, et chaque action coûte d'autant plus sur ta limite.
// À 300 k, ses actions coûtent deux à trois fois moins, résumés compris. La jauge de fatigue se mesure sur cette
// fenêtre. CLAUDE_CODE_AUTO_COMPACT_WINDOW, s'il est défini dans ton environnement, passe avant.
export const COMPACT_WINDOW = 300000;

// Erreurs de l'API : type (l'interface adapte les actions proposées) et message pour le chef.
const API_ERRORS = {
  authentication_failed: ['auth', 'claude n’est plus connecté à ton compte : lance « claude » puis /login dans un terminal, puis clique « Vérifier la connexion ».'],
  oauth_org_not_allowed: ['auth', 'Ton organisation n’autorise pas ce compte pour Claude Code : vérifie ton compte avec /login.'],
  account_on_hold: ['auth', 'Ton compte Claude est suspendu : regarde sur claude.ai.'],
  verification_required: ['auth', 'Ton compte Claude demande une vérification : ouvre claude.ai, puis clique « Vérifier la connexion ».'],
  cloud_credential_error: ['auth', 'Les identifiants de ton fournisseur cloud sont refusés : vérifie ta configuration.'],
  billing_error: ['limit', 'Problème de facturation sur ton compte Claude : vérifie ton abonnement.'],
  rate_limit: ['limit', 'Limite d’utilisation de ton abonnement atteinte.'],
  overloaded: ['overloaded', 'Les serveurs de Claude sont saturés : réessaie dans quelques minutes.'],
  server_error: ['server', 'Les serveurs de Claude ont renvoyé une erreur : réessaie dans quelques minutes.'],
  model_not_found: [null, 'Ce modèle n’est pas disponible pour ton compte : recrute ce membre avec un autre profil.'],
};
const STARTUP_FAILURES = {
  cwd_unavailable: ['missing-worktree', 'Le dossier de travail de ce membre est introuvable.'],
  cli_version_too_old: [null, 'La version de Claude Code est trop ancienne pour le bureau : mets-la à jour (npm install -g @anthropic-ai/claude-code).'],
  temp_dir_unusable: [null, 'Claude Code ne peut pas écrire dans le dossier temporaire de Windows.'],
  shell_tool_missing: [null, 'Claude Code ne trouve pas de shell (Git Bash) : installe Git pour Windows.'],
};
// Une reprise refusée parce que la conversation n'existe plus : seul cas où l'on oublie l'identifiant de session.
const RESUME_GONE = /No conversation found with session ID|Failed to resume session|could not find session|is not a UUID and does not match any session title|requires a valid session ID/i;
const NETWORK = /ECONNRESET|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|ECONNREFUSED|socket hang up|network/i;

// « Toujours » ne vaut que pour la session de ce membre : jamais de règle écrite dans les réglages du projet,
// jamais d'accès à un dossier hors de son worktree. En mode auto, jamais de changement de mode (« accepter les
// modifications » ferait redescendre le membre du mode auto au mode « fichiers seulement »).
function sessionSuggestions(list, mode) {
  return (list || [])
    .filter((s) => s.type !== 'addDirectories' && (s.destination === 'session' || s.destination === 'localSettings'))
    .filter((s) => !(mode === 'auto' && s.type === 'setMode'))
    .map((s) => (s.destination === 'session' ? s : { ...s, destination: 'session' }));
}

// Mode auto : ce que le classificateur ne doit pas décider seul. Tout ce qui sort du poste (push, pull request,
// appels à l'API GitHub), et, dans un worktree partagé, les commandes git qui changent le dépôt sous les pieds
// des collègues. Ces commandes reviennent au chef (« ask »). Repérage par motif : une commande déguisée peut y
// échapper, c'est un filet de sécurité, pas une barrière.
const GIT_OPTS = String.raw`(?:(?:-C|-c)\s+\S+\s+|--?[\w-]+(?:=\S+)?\s+)*`;
const OUTWARD = new RegExp(String.raw`(^|[;&|(\s\x60])(git\s+${GIT_OPTS}push\b|gh\s+(pr|release|repo|api|gist)\b)`, 'i');
const GIT_CHANGES = new RegExp(String.raw`(^|[;&|(\s\x60])git\s+${GIT_OPTS}(commit|reset|checkout|switch|stash|rebase|merge|clean|restore|cherry-pick|revert|am|rm|mv|pull|tag|branch\s+-[dDmM])\b`, 'i');
export function autoGuard(command, shared) {
  const cmd = String(command || '');
  if (OUTWARD.test(cmd)) return 'Mode auto : tout ce qui sort du poste (push, pull request) demande ton accord.';
  if (shared && GIT_CHANGES.test(cmd)) return 'Mode auto, worktree partagé : les commandes git qui changent le dépôt demandent ton accord.';
  return null;
}
// Claude in Chrome : le navigateur du chef, que Claude Code pilote quand il est lancé avec --chrome (accès donné membre
// par membre). Le chef y est connecté à ses comptes.
export const CHROME_SERVER = 'claude-in-chrome';
const CHROME_TOOL = `mcp__${CHROME_SERVER}__`;
// Ce qui ne fait que regarder (ou ouvre un onglet vide) : accepté sans demander, quel que soit le mode.
const CHROME_LOOKS = new Set(['tabs_context_mcp', 'tabs_create_mcp', 'read_page', 'find', 'get_page_text', 'read_console_messages', 'read_network_requests', 'resize_window']);
const COMPUTER_LOOKS = new Set(['screenshot', 'scroll', 'scroll_to', 'zoom', 'wait']);
export function chromeLook(name, input) {
  if (!String(name || '').startsWith(CHROME_TOOL)) return false;
  const tool = name.slice(CHROME_TOOL.length);
  return CHROME_LOOKS.has(tool) || (tool === 'computer' && COMPUTER_LOOKS.has(input?.action));
}
const LOCAL_HOST = /^(localhost|127(\.\d{1,3}){3}|0\.0\.0\.0|\[::1?\]|[\w-]+\.localhost)$/i;
export function localUrl(url) {
  try {
    const s = String(url || '').trim();
    const u = new URL(/^[a-z][\w+.-]*:\/\//i.test(s) ? s : `http://${s}`);
    return /^https?:$/.test(u.protocol) && LOCAL_HOST.test(u.hostname);
  } catch { return false; }
}
// Mode auto : ce que Claude fait dans le navigateur (clic, saisie, navigation, script) revient au chef, sauf sur une
// page locale (serveur de développement), laissée au classificateur. tabs : page locale ou non de chaque onglet,
// d'après les navigations du membre (mises à jour ici) ; un onglet inconnu compte comme extérieur. Un clic sur un
// lien peut changer de site sans qu'on le sache : c'est un filet de sécurité, pas une barrière.
const CHROME_OUT = 'Mode auto : ce qu’il fait dans ton navigateur hors d’une page locale (clic, saisie, navigation) demande ton accord.';
export function chromeGuard(name, input, tabs = new Map()) {
  if (!String(name || '').startsWith(CHROME_TOOL)) return null;
  const tool = name.slice(CHROME_TOOL.length);
  const i = input || {};
  if (tool === 'browser_batch') {
    let why = null;
    for (const step of Array.isArray(i.actions) ? i.actions : []) why = chromeGuard(`${CHROME_TOOL}${step?.name}`, step?.input, tabs) || why;
    return why;
  }
  if (tool === 'navigate') {
    // « back » / « forward » : on ne sait plus sur quelle page est l'onglet.
    const local = localUrl(i.url);
    if (i.tabId != null) tabs.set(String(i.tabId), local);
    return local ? null : CHROME_OUT;
  }
  if (chromeLook(name, i)) return null;
  return tabs.get(String(i.tabId)) === true ? null : CHROME_OUT;
}

// Les outils du référent : un serveur MCP qui tourne dans le Bureau (team : les fonctions du bureau, voir
// Office.teamApi). Faire le point, écrire à une recrue et lire un compte rendu ne demandent rien ; chaque recrutement
// passe par le chef, sauf s'il a choisi « Toujours » pour cette session.
export const TEAM_SERVER = 'bureau';
const TEAM_TOOL = `mcp__${TEAM_SERVER}__`;
export const RECRUIT_TOOL = `${TEAM_TOOL}recruter`;
const TEAM_FREE = new Set(['equipe', 'consigne', 'compte_rendu'].map((n) => `${TEAM_TOOL}${n}`));
const RECRUIT_ALWAYS = 'Le laisser recruter sans te demander jusqu’à la fin de sa session';
function teamServer(team) {
  const reply = async (fn) => {
    try { return { content: [{ type: 'text', text: String(await fn()) }] }; } catch (e) { return { content: [{ type: 'text', text: e?.message || String(e) }], isError: true }; }
  };
  return createSdkMcpServer({
    name: TEAM_SERVER,
    version: '1.0.0',
    tools: [
      tool('equipe', 'Fait le point sur ta tâche : ses dépôts et leurs worktrees, les postes libres, et chaque membre (profil, état, activité, mission, dernier résumé).', {},
        () => reply(() => team.state())),
      tool('recruter', 'Recrute un membre dans ta tâche (le chef valide chaque recrutement). Il travaille dans le worktree du dépôt choisi, avec sa propre session Claude, et ne voit pas ta conversation : donne-lui une mission précise et complète. Le Bureau t’écrit quand il a fini, est bloqué ou pose une question.', {
        depot: z.string().describe('Nom du dépôt où il travaille (voir equipe). Facultatif si la tâche n’en a qu’un.').optional(),
        mission: z.string().describe('Sa mission : le but, le périmètre (fichiers, routes…), ce qu’il ne doit pas toucher, et comment vérifier.'),
        profil: z.enum(['senior', 'poly', 'junior']).describe('senior : Opus, travail complexe ; poly : Sonnet, développement courant (par défaut) ; junior : Haiku, tâches simples.').optional(),
        autonomie: z.enum(['ask', 'edits', 'plan', 'auto']).describe('ask : le chef valide chaque commande ; edits : fichiers sans demander ; plan : plan validé d’abord ; auto : le chef n’est consulté qu’en cas de doute. Jamais plus que la tienne (par défaut, la tienne).').optional(),
      }, (args) => reply(() => team.recruit(args))),
      tool('consigne', 'Écrit à l’une de tes recrues : une consigne, une précision, une correction, ou la réponse à sa question.', {
        membre: z.string().describe('Son nom'),
        texte: z.string().describe('Ton message'),
      }, (args) => reply(() => team.talk(args.membre, args.texte))),
      tool('compte_rendu', 'Lit le compte rendu complet d’un membre de ta tâche (son dernier message de fin de tour), avec son état.', {
        membre: z.string().describe('Son nom'),
      }, (args) => reply(() => team.report(args.membre))),
    ],
  });
}

function alwaysLabel(suggestions) {
  return suggestions.map((s) => {
    if (s.type === 'setMode' && s.mode === 'acceptEdits') return 'Accepter sans demander toutes ses modifications de fichiers (et les commandes mkdir, touch, rm, rmdir, mv, cp et sed) jusqu’à la fin de sa session';
    if (s.type === 'addRules' && s.behavior === 'allow') return `Toujours autoriser ${s.rules.map((r) => r.ruleContent ? `${r.toolName}(${r.ruleContent})` : r.toolName).join(', ')} jusqu’à la fin de sa session`;
    return null;
  }).filter(Boolean).join(' ; ') || null;
}

// Questions d'AskUserQuestion, nettoyées pour l'interface : texte, intitulé court, options (libellé et explication),
// choix multiple. Une question sans texte est ignorée.
const cut = (s, n) => String(s ?? '').trim().slice(0, n);
export function chefQuestions(input) {
  return (Array.isArray(input?.questions) ? input.questions : []).slice(0, 4).map((q) => ({
    question: cut(q?.question, 1000),
    header: cut(q?.header, 40),
    multiSelect: !!q?.multiSelect,
    options: (Array.isArray(q?.options) ? q.options : []).slice(0, 6).map((o) => ({ label: cut(o?.label, 200), description: cut(o?.description, 600) })).filter((o) => o.label),
  })).filter((q) => q.question);
}

// File d'attente des messages du chef : l'Agent SDK la lit comme un AsyncIterable.
function inputQueue() {
  const items = [];
  let wake = null, ended = false;
  async function* iterate() {
    while (true) {
      while (items.length) yield items.shift();
      if (ended) return;
      await new Promise((r) => { wake = r; });
      wake = null;
    }
  }
  return {
    iterable: iterate(),
    // L'identifiant permet de relier chaque résultat (et le reçu d'interruption) à la consigne qu'il traite.
    // content : un texte, ou des blocs (texte puis images jointes par le chef).
    push(content, uuid) { items.push({ type: 'user', uuid, message: { role: 'user', content }, parent_tool_use_id: null }); wake?.(); },
    end() { ended = true; wake?.(); },
  };
}

const resetTime = (at) => new Date(at < 1e12 ? at * 1000 : at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });

// Liste de tâches de Claude : c'est l'avancement du membre. TodoWrite la réécrit en entier ; les versions récentes
// de Claude Code la tiennent tâche par tâche (TaskCreate, dont l'identifiant arrive avec le résultat, et TaskUpdate).
const PLAN_TOOLS = new Set(['TodoWrite', 'TaskCreate', 'TaskUpdate']);
const PLAN_MAX = 40;
const STATUSES = new Set(['pending', 'in_progress', 'completed']);
const planText = (s) => firstLine(String(s || ''), 160);
export function planTracker() {
  let todos = [];
  const creating = new Map(); // appel TaskCreate → tâche en attente de son identifiant
  const copy = () => todos.map(({ id, text, active, status }) => ({ ...(id ? { id } : {}), text, active, status }));
  return {
    // Appel d'outil de l'assistant : true si la liste a changé.
    use(block) {
      const i = block.input || {};
      if (block.name === 'TodoWrite' && Array.isArray(i.todos)) {
        todos = i.todos.slice(0, PLAN_MAX).map((t) => ({ text: planText(t?.content), active: planText(t?.activeForm || t?.content), status: STATUSES.has(t?.status) ? t.status : 'pending' })).filter((t) => t.text);
        return true;
      }
      if (block.name === 'TaskCreate' && block.id && i.subject) creating.set(block.id, { text: planText(i.subject), active: planText(i.activeForm || i.subject), status: 'pending' });
      if (block.name === 'TaskUpdate' && i.taskId != null) {
        const t = todos.find((x) => String(x.id) === String(i.taskId));
        if (!t) return false;
        if (i.status === 'deleted') { todos = todos.filter((x) => x !== t); return true; }
        if (STATUSES.has(i.status)) t.status = i.status;
        if (i.subject) t.text = planText(i.subject);
        if (i.activeForm) t.active = planText(i.activeForm);
        return true;
      }
      return false;
    },
    // Résultat d'outil (message « user ») : l'identifiant d'une tâche créée. true si la liste a changé.
    result(m) {
      let changed = false;
      for (const b of Array.isArray(m.message?.content) ? m.message.content : []) {
        if (b?.type !== 'tool_result' || !creating.has(b.tool_use_id)) continue;
        const t = creating.get(b.tool_use_id);
        creating.delete(b.tool_use_id);
        if (b.is_error) continue;
        const text = typeof b.content === 'string' ? b.content : Array.isArray(b.content) ? b.content.map((c) => c?.text || '').join(' ') : '';
        const id = m.tool_use_result?.task?.id ?? /#\s*(\w+)/.exec(text)?.[1];
        if (id == null || todos.length >= PLAN_MAX) continue;
        todos.push({ id: String(id), ...t });
        changed = true;
      }
      return changed;
    },
    list: copy,
  };
}

// La pause café : la commande /compact de Claude Code, et ce que son résumé doit garder pour que le membre reprenne
// sans rien relire d'inutile.
export const COMPACT_PROMPT = '/compact Garde ta mission, ce qui est fait et ce qui reste à faire, les fichiers que tu as modifiés, les décisions prises avec le chef et ses dernières consignes.';

// Les autres worktrees de la tâche se lisent sans demander (pour vérifier le contrat d'API), mais ne se modifient jamais.
const READ_TARGET = { Read: (i) => i.file_path, Grep: (i) => i.path, Glob: (i) => i.path };
const EDIT_TARGET = { Edit: (i) => i.file_path, MultiEdit: (i) => i.file_path, Write: (i) => i.file_path, NotebookEdit: (i) => i.notebook_path };
const SIBLING_EDIT = 'Ce dossier est le worktree d’un autre dépôt de la tâche : tu peux le lire, pas le modifier. Décris précisément le changement nécessaire dans ton compte rendu, le chef le transmettra.';
// Les pièces jointes du chef (dossier de la tâche, hors des worktrees) se lisent sans demander, sans se modifier.
const ATTACH_EDIT = 'Ce dossier contient les pièces jointes du chef : tu peux les lire, pas les modifier. Copie dans ton worktree ce dont le projet a besoin.';
// Le référent supervise : il n'a pas de worktree (son dossier de travail est un dossier de notes) et ne modifie aucun dépôt.
const LEAD_EDIT = 'Tu es le référent : tu lis les worktrees de la tâche, tu ne les modifies pas. Confie ce changement à une recrue (outil consigne, ou recruter).';
// Le relecteur et l'enquêteur ne font que lire : ni le worktree relu, ni les dépôts du ticket ne se modifient.
const WATCH_EDIT = {
  relecteur: 'Tu es le relecteur : tu lis, tu ne modifies rien. Décris la correction attendue dans ta remarque.',
  enqueteur: 'Tu enquêtes en lecture seule : décris le correctif dans ton analyse, un membre le fera si le chef lance un dev.',
};
export const supervisor = (agent) => !!agent?.referent && !agent.worktreeId;
// Ceux qui ne travaillent dans aucun worktree et ne modifient aucun dépôt : le référent, le relecteur, l'enquêteur.
export const watcher = (agent) => supervisor(agent) || agent?.kind === 'relecteur' || agent?.kind === 'enqueteur';

// Consignes d'équipe ajoutées au prompt système. context : { task: { name, brief }, project, mates: [{ name, mission }],
// siblings: [{ project, branch, path, members }] }, préparé par le bureau au démarrage de la session.
export function teamPrompt(agent, context) {
  const c = context || {};
  // Le relecteur et l'enquêteur ont leurs propres consignes (relecture.js, support.js).
  if (agent.kind === 'relecteur') return relecturePrompt(agent, c.relecture || {});
  if (agent.kind === 'enqueteur') return enquetePrompt(agent, c.enquete || {});
  const lead = supervisor(agent);
  const lines = [`Tu es ${agent.name}, membre de l'équipe d’Agents’ Workspace.`];
  if (lead) lines.push(`Tu supervises la tâche « ${c.task?.name || 'en cours'} ». Tu n’es rattaché à aucun dépôt : ton dossier de travail est un dossier de notes, hors des dépôts, où tu peux écrire ton plan et tes notes. Tu ne modifies aucun dépôt.`);
  else if (c.task) lines.push(`Tu travailles sur la tâche « ${c.task.name} », dans le worktree ${c.project ? `du dépôt ${c.project} ` : ''}(branche ${agent.branch}). Tu ne modifies que ce worktree.`);
  else lines.push(`Tu travailles uniquement dans ce worktree (branche ${agent.branch}).`);
  lines.push(`Ta mission : ${agent.mission}`);
  if (c.task?.brief) {
    lines.push('', 'Brief de la tâche, commun à toute l’équipe (contrat d’API, décisions partagées). Respecte-le ; si ta mission t’oblige à t’en écarter, dis-le clairement dans ton compte rendu au lieu de le contourner :', '<brief>', c.task.brief, '</brief>');
  }
  if (c.mates?.length) {
    lines.push('', `D’autres membres travaillent en même temps que toi dans ce même worktree : ${c.mates.map((m) => `${m.name} (${m.mission})`).join(' ; ')}.`,
      'Vous partagez les mêmes fichiers : ne touche pas à ce qui relève de leur mission, relis un fichier juste avant de le modifier, et ne lance aucune commande git qui change l’état du dépôt (commit, reset, checkout, switch, stash, rebase, merge, clean) : le chef livre le travail de tout le worktree.');
  }
  if (lead) {
    lines.push('', c.siblings?.length ? 'Les dépôts de la tâche, chacun dans son worktree. Tu peux tous les lire (Read, Grep, Glob, et les commandes git qui ne changent rien, comme git -C <dossier> log ou diff), jamais les modifier :' : 'La tâche n’a pas encore de dépôt.',
      ...(c.siblings || []).map((s) => `- ${s.project} (branche ${s.branch}) : ${s.path}${s.members?.length ? ` — ${s.members.join(', ')} y travaille${s.members.length > 1 ? 'nt' : ''}` : ''}`));
  } else if (c.siblings?.length) {
    lines.push('', 'Les autres dépôts de la tâche ont chacun leur worktree. Tu peux les lire (Read, Grep, Glob) pour vérifier ce qui y existe vraiment, par exemple les routes, les formats et les noms de champs du contrat d’API, mais jamais les modifier :',
      ...c.siblings.map((s) => `- ${s.project} (branche ${s.branch}) : ${s.path}${s.members?.length ? ` — ${s.members.join(', ')} y travaille${s.members.length > 1 ? 'nt' : ''}` : ''}`),
      'Si un changement y est nécessaire, décris-le précisément dans ton compte rendu : le chef le transmettra.');
  }
  if (agent.referent) {
    lines.push('', 'Tu es le référent de cette tâche : tu organises le travail de l’équipe plutôt que de tout faire toi-même. Tes outils (serveur bureau) :',
      '- equipe : fais le point (dépôts, postes libres, membres et leur état) ;',
      '- recruter : recrute un membre dans le worktree d’un dépôt de la tâche (le chef valide chaque recrutement). Il ne voit pas ta conversation : donne-lui une mission précise et complète. Choisis le profil selon la difficulté et ne recrute que si c’est utile ; évite de mettre deux membres sur les mêmes fichiers ;',
      '- consigne : écris à l’une de tes recrues (précision, correction, réponse à sa question) ;',
      '- compte_rendu : lis le compte rendu d’un membre.',
      `Le Bureau t’écrit quand l’une de tes recrues a fini, est bloquée ou pose une question. Leurs demandes de permission vont au chef, pas à toi. ${lead ? 'Tout changement de code passe par une recrue' : 'Ne modifie pas toi-même les fichiers sur lesquels tes recrues travaillent'}. Vérifie leur travail en le lisant dans leurs worktrees, puis fais au chef une synthèse claire : ce qui est fait, ce qui reste, ce qu’il doit décider.`);
  }
  if (c.lead) {
    lines.push('', `C’est ${c.lead}, le référent de la tâche, qui t’a confié cette mission : ses messages commencent par « Message de ${c.lead} ». Ton compte rendu de fin de tour lui est transmis : rends-le complet et précis (ce qui est fait, comment le vérifier, ce qui reste).`);
  }
  if (agent.chrome) {
    lines.push('', 'Tu as accès au navigateur Chrome du chef (outils claude-in-chrome), par exemple pour vérifier ton travail dans une vraie page sur le serveur de développement local.',
      'Le chef y est connecté à ses comptes, et d’autres membres peuvent s’en servir en même temps : travaille dans tes propres onglets, ne touche pas aux autres, et demande-lui avant toute action irréversible sur un site extérieur (envoyer, publier, acheter, supprimer).');
  }
  lines.push('', 'Quand tu as besoin d’une décision ou d’une précision du chef, utilise l’outil AskUserQuestion, avec 2 à 4 options courtes et claires : il y répond d’un clic. Ne pose ta question en texte que si elle ne se prête pas à des options.');
  lines.push('', 'Le chef est francophone : écris-lui en français, y compris les descriptions de tes commandes.');
  return lines.join('\n');
}

// queryImpl : remplacé par un faux SDK dans les tests (aucune vraie session n’est lancée).
// readRoots : fonction qui renvoie les autres worktrees de la tâche (relue à chaque demande).
// attachDir : fonction qui renvoie le dossier des pièces jointes de la tâche.
// sharedWith : fonction qui renvoie les collègues du même worktree (relue à chaque commande).
// firstPrompt, comme chaque consigne : un texte, ou des blocs (texte puis images jointes).
// team : les outils du référent (Office.teamApi), seulement pour lui.
export function startRealSession(agent, { claudePath, projectRoot, onEvent, resume, firstPrompt, permissionMode, context, readRoots, attachDir, sharedWith, team, plugins = [], queryImpl = query }) {
  const input = inputQueue();
  const pending = new Map();
  const sent = new Set(); // consignes envoyées dont le résultat n'est pas encore arrivé
  const doomed = new Set(); // consignes dont le tour a été interrompu par une pause
  const dropped = new Set(); // consignes retirées de la file par un arrêt : elles ne s'exécuteront jamais
  // Mode de permission réellement appliqué par Claude Code (annoncé au démarrage et à chaque changement).
  let liveMode = permissionMode || MODES[agent.autonomy] || 'default';
  let modeSeen = 0;
  let closed = false, turnActive = false, interrupting = false, progressed = false, resumeRejected = false;
  // armed : le CLI a commencé à traiter (un premier tour a produit quelque chose) ; resultError : erreur déjà signalée.
  let armed = false, resultError = false;
  let apiError = null, limit = null, child = null, stderrTail = '', said = '';
  const plan = planTracker();
  // Le référent supervise toute la tâche : ses chemins ne sont pas « hors du worktree », il n’en a pas. Le relecteur
  // et l'enquêteur non plus : ils lisent ailleurs que dans leur dossier de travail.
  const lead = supervisor(agent);
  const watching = watcher(agent);
  const here = watching ? '' : agent.worktreePath;
  const lockedEdit = WATCH_EDIT[agent.kind] || (lead ? LEAD_EDIT : SIBLING_EDIT);
  const chromeTabs = new Map(); // onglet de Chrome → page locale ou non (voir chromeGuard)
  let recruitFree = false; // le chef a choisi « Toujours » pour ses recrutements
  // La pause café (/compact) : ses messages, la compaction en cours et ce qu'elle a libéré (compact_boundary).
  const compactIds = new Set();
  let compacting = false, compactMeta = null;
  const send = (content, uuid = randomUUID()) => { sent.add(uuid); turnActive = true; resultError = false; input.push(content, uuid); return uuid; };
  if (firstPrompt) send(firstPrompt);

  // Le remplissage de son contexte (ce que montre /context), lu sans requête au modèle : sa « fatigue ». Relu
  // après chaque tour et chaque compaction ; une lecture demandée pendant une autre est refaite juste après.
  let contextBusy = false, contextAgain = false;
  function readContext() {
    if (closed || typeof q.getContextUsage !== 'function') return;
    if (contextBusy) { contextAgain = true; return; }
    contextBusy = true;
    Promise.resolve().then(() => q.getContextUsage({ detail: 'summary' })).then((r) => {
      const pct = Number.isFinite(r?.percentage) ? r.percentage : r?.totalTokens > 0 && r?.rawMaxTokens > 0 ? (r.totalTokens / r.rawMaxTokens) * 100 : null;
      if (closed || pct == null) return;
      const max = r.rawMaxTokens || r.maxTokens;
      onEvent({ type: 'context', pct: Math.max(0, Math.round(pct)), tokens: Number.isFinite(r.totalTokens) ? r.totalTokens : null, max: Number.isFinite(max) ? max : null });
    }).catch(() => { /* CLI trop ancien ou session fermée : la jauge garde sa dernière valeur */ }).finally(() => {
      contextBusy = false;
      if (contextAgain) { contextAgain = false; readContext(); }
    });
  }
  function compactingNow(on) {
    if (compacting === on) return;
    compacting = on;
    onEvent({ type: 'compacting', on });
  }

  // Dossiers lisibles sans demander mais jamais modifiables (relus à chaque fois) : les autres worktrees de la
  // tâche et les pièces jointes du chef. Renvoie celui qui contient p, avec le refus à opposer à une modification.
  function readOnlyArea(p) {
    if (!p) return null;
    const areas = [];
    try { for (const r of readRoots?.() || []) if (r) areas.push({ root: r, edit: lockedEdit }); } catch { /* aucun */ }
    try { const d = attachDir?.(); if (d) areas.push({ root: d, edit: ATTACH_EDIT }); } catch { /* aucun */ }
    return areas.find((z) => isWithin(p, z.root, agent.worktreePath)) || null;
  }

  // Question de Claude (AskUserQuestion) : elle attend la réponse du chef, qui choisit parmi les options ou écrit
  // la sienne. Sa réponse revient à Claude comme réponse à l'outil (answers, par texte de question).
  function askChef(toolInput, opts) {
    const questions = chefQuestions(toolInput);
    if (!questions.length) return Promise.resolve({ behavior: 'deny', message: 'Pose plutôt ta question en texte dans ta réponse : le chef te répondra par une consigne.' });
    return new Promise((resolve) => {
      const id = randomUUID();
      pending.set(id, { resolve, input: toolInput, suggestions: [], questions });
      opts.signal?.addEventListener('abort', () => {
        if (pending.delete(id)) { resolve({ behavior: 'deny', message: 'Question annulée.' }); onEvent({ type: 'request-cancelled', requestId: id }); }
      });
      onEvent({
        type: 'waiting',
        request: {
          id, tool: 'Question', detail: questions[0].question, full: questions.map((q) => q.question).join('\n'), why: said || null,
          questions, title: null, reason: null, blockedPath: null, noAlways: true, alwaysLabel: null, defaultNo: false,
        },
      });
    });
  }

  function canUseTool(toolName, toolInput, opts) {
    if (toolName === 'AskUserQuestion') return askChef(toolInput, opts);
    // Regarder la page (capture, texte, console) : accepté sans demander. Seules les actions sont soumises au chef.
    // De même pour les outils du référent, sauf le recrutement.
    if (chromeLook(toolName, toolInput) || TEAM_FREE.has(toolName)) return Promise.resolve({ behavior: 'allow', updatedInput: toolInput });
    const read =READ_TARGET[toolName]?.(toolInput || {});
    // Lecture dans un autre worktree de la tâche ou dans les pièces jointes (et seulement là, y compris le chemin
    // que Claude Code a bloqué).
    if (read && readOnlyArea(read) && (!opts.blockedPath || readOnlyArea(opts.blockedPath))) return Promise.resolve({ behavior: 'allow', updatedInput: toolInput });
    const locked = readOnlyArea(EDIT_TARGET[toolName]?.(toolInput || {}));
    if (locked) return Promise.resolve({ behavior: 'deny', message: locked.edit });
    return new Promise((resolve) => {
      const id = randomUUID();
      // « Pourquoi » : la dernière phrase de Claude avant sa demande, quand il en a écrit une.
      const desc = describeRequest(toolName, toolInput, agent.worktreePath, said);
      const outside = !!desc.outside || !!opts.blockedPath;
      const suggestions = outside ? [] : sessionSuggestions(opts.suggestions, liveMode);
      // Un recrutement : « Toujours » est tenu par le bureau (la règle de Claude Code ne passerait pas sa règle à lui).
      const recruiting = toolName === RECRUIT_TOOL;
      pending.set(id, { resolve, input: toolInput, suggestions, recruiting });
      opts.signal?.addEventListener('abort', () => {
        if (pending.delete(id)) { resolve({ behavior: 'deny', message: 'Demande annulée.' }); onEvent({ type: 'request-cancelled', requestId: id }); }
      });
      onEvent({
        type: 'waiting',
        request: {
          id, ...desc,
          title: opts.title || null, reason: opts.decisionReason || null, blockedPath: opts.blockedPath || null,
          noAlways: recruiting ? false : !!opts.suppressAlwaysAllowRule || !suggestions.length,
          alwaysLabel: recruiting ? RECRUIT_ALWAYS : alwaysLabel(suggestions), defaultNo: !!opts.defaultToNo,
        },
      });
    });
  }

  // Règles du bureau, appliquées avant toute décision de Claude Code (règles, mode, classificateur du mode auto) :
  // les autres worktrees de la tâche et les pièces jointes ne se modifient jamais ; en mode auto, push, PR et (worktree partagé)
  // commandes git qui changent le dépôt reviennent au chef.
  async function preToolUse(hook) {
    const decide = (permissionDecision, permissionDecisionReason) => ({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision, permissionDecisionReason } });
    try {
      const name = hook?.tool_name;
      const ti = hook?.tool_input || {};
      const locked = readOnlyArea(EDIT_TARGET[name]?.(ti));
      if (locked) return decide('deny', locked.edit);
      // Le référent : faire le point, écrire, lire passent ; un recrutement revient au chef, quel que soit le mode.
      if (TEAM_FREE.has(name)) return decide('allow', 'Outil du référent');
      if (name === RECRUIT_TOOL && !recruitFree) return decide('ask', 'Un recrutement passe par toi.');
      // Navigateur : les pages de chaque onglet sont suivies dans tous les modes, la règle ne joue qu'en mode auto.
      const browser = chromeGuard(name, ti, chromeTabs);
      if (browser && liveMode === 'auto') return decide('ask', browser);
      if (liveMode === 'auto' && (name === 'Bash' || name === 'PowerShell')) {
        let shared = false;
        try { shared = !!sharedWith?.()?.length; } catch { shared = false; }
        // Le référent, le relecteur et l'enquêteur ne changent aucun dépôt : leurs commandes git qui en changeraient
        // un te reviennent toujours.
        const why = autoGuard(ti.command, shared || watching);
        if (why) return decide('ask', why);
      }
    } catch { /* un incident ici ne bloque pas le membre : Claude Code décide comme d'habitude */ }
    return {};
  }

  const q = queryImpl({
    prompt: input.iterable,
    options: {
      cwd: agent.worktreePath,
      // Les réglages de projet (hooks, permissions, MCP) viennent du dépôt choisi par le chef, pas du contenu de la branche.
      projectConfigRoot: projectRoot,
      model: MODELS[agent.role] || MODELS.poly,
      permissionMode: liveMode,
      pathToClaudeCodeExecutable: claudePath || undefined,
      settingSources: ['user', 'project', 'local'],
      // Réglages propres à la session (au-dessus de ceux de l'utilisateur et du projet) : voir COMPACT_WINDOW.
      settings: { autoCompactWindow: COMPACT_WINDOW },
      systemPrompt: { type: 'preset', preset: 'claude_code', append: teamPrompt(agent, context) },
      ...(resume ? { resume } : {}),
      // Accès à Chrome : sans terminal, Claude Code ne branche le navigateur qu'avec cette option.
      ...(agent.chrome ? { extraArgs: { chrome: null } } : {}),
      ...(team ? { mcpServers: { [TEAM_SERVER]: teamServer(team) } } : {}),
      // Les skills importés dans le Bureau pour les membres (un plugin local, voir skills.js).
      ...(plugins?.length ? { plugins } : {}),
      env: sessionEnv(),
      // On garde la main sur le processus pour pouvoir l'arrêter vraiment (Windows) et lire ses dernières erreurs.
      spawnClaudeCodeProcess: (o) => {
        child = spawn(o.command, o.args, { cwd: o.cwd, env: o.env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, signal: o.signal });
        child.stderr?.setEncoding('utf8');
        child.stderr?.on('data', (d) => { stderrTail = (stderrTail + d).slice(-4000); });
        child.stderr?.on('error', (err) => { stderrTail = `${stderrTail}\n[stderr] ${err.message}`.slice(-4000); });
        return child;
      },
      canUseTool,
      hooks: { PreToolUse: [{ hooks: [preToolUse] }] },
    },
  });

  function failure(m) {
    if (resume && RESUME_GONE.test(`${(m.errors || []).join('\n')}\n${m.result || ''}`)) {
      resumeRejected = true;
      return { kind: 'resume-lost', message: 'La conversation précédente de ce membre est introuvable : la prochaine consigne démarrera une nouvelle session.' };
    }
    const startup = STARTUP_FAILURES[m.startup_failure_reason];
    if (startup) return { kind: startup[0], message: startup[1] };
    const text = String(m.errors?.[0] || m.result || '');
    // Une limite ne compte que si elle est encore en vigueur et que l'erreur ne dit pas autre chose.
    const resetAt = limit?.resetsAt ? (limit.resetsAt < 1e12 ? limit.resetsAt * 1000 : limit.resetsAt) : null;
    const rejectedNow = limit?.status === 'rejected' && (!resetAt || resetAt > Date.now()) && (!apiError || apiError === 'rate_limit');
    if (USAGE_LIMIT_ERROR_PREFIXES.some((p) => text.startsWith(p)) || rejectedNow) {
      const when = resetAt && resetAt > Date.now() ? ` Reprise possible vers ${resetTime(limit.resetsAt)}.` : '';
      return { kind: 'limit', message: `Limite d’utilisation de ton abonnement atteinte.${when}${text ? ` (${firstLine(text, 120)})` : ''}` };
    }
    if (API_ERRORS[apiError]) return { kind: API_ERRORS[apiError][0], message: API_ERRORS[apiError][1] };
    if (NETWORK.test(text)) return { kind: 'network', message: 'Connexion à Claude impossible : vérifie ta connexion internet, puis relance.' };
    return { kind: null, message: firstLine(text) || 'La session s’est arrêtée sur une erreur' };
  }

  (async () => {
    try {
      for await (const m of q) {
        if (m.type === 'system' && m.subtype === 'init') {
          if (m.permissionMode) liveMode = m.permissionMode;
          // chrome : état du navigateur pour un membre qui y a accès ('absent' : Claude Code ne l'a pas branché).
          const chrome = agent.chrome ? (m.mcp_servers || []).find((s) => s.name === CHROME_SERVER)?.status || 'absent' : undefined;
          onEvent({ type: 'started', sessionId: m.session_id, apiKeySource: m.apiKeySource, mode: m.permissionMode, chrome });
        } else if (m.type === 'system' && m.subtype === 'status') {
          if (m.permissionMode) { liveMode = m.permissionMode; modeSeen++; onEvent({ type: 'mode', mode: m.permissionMode }); }
          // log : l'étape est aussi notée dans le journal de conversation (note : un incident, step : une action).
          // Une pause café demandée par le chef n'est pas un tour de travail : son état ne change pas.
          if (m.status === 'compacting') {
            compactingNow(true);
            if (!interrupting && !compactIds.size) onEvent({ type: 'working', action: 'Résume la conversation pour libérer de la place', log: 'note' });
          } else if (m.status === 'requesting' || m.compact_result) compactingNow(false);
        } else if (m.type === 'system' && m.subtype === 'compact_boundary') {
          // La conversation vient d'être résumée (à la demande, ou d'elle-même quand le contexte est plein).
          compactMeta = m.compact_metadata || {};
          compactingNow(false);
          readContext();
        } else if (m.type === 'system' && m.subtype === 'api_retry') {
          if (!interrupting) onEvent({ type: 'working', action: `Claude ne répond pas (${m.error_status ?? 'réseau'}) : nouvel essai ${m.attempt}/${m.max_retries}`, log: 'note' });
        } else if (m.type === 'system' && m.subtype === 'permission_denied') {
          if (!interrupting) onEvent({ type: 'working', action: `Action refusée automatiquement : ${m.tool_name}`, log: 'note' });
        } else if (m.type === 'rate_limit_event') {
          const prev = limit;
          limit = m.rate_limit_info || null;
          // Jauge de limite, avertissements et garde-fou contre l'usage supplémentaire payant : gérés par le bureau.
          if (limit) onEvent({ type: 'ratelimit', info: limit, changed: prev?.status !== limit.status || prev?.resetsAt !== limit.resetsAt || prev?.rateLimitType !== limit.rateLimitType });
        } else if (m.type === 'user' && !m.parent_tool_use_id) {
          // Les résultats des outils sont revenus : la dernière phrase de Claude ne justifie plus la prochaine demande.
          said = '';
          if (plan.result(m)) onEvent({ type: 'plan', todos: plan.list() });
        } else if (m.type === 'assistant') {
          progressed = true;
          resultError = false;
          if (!m.parent_tool_use_id) armed = true;
          if (m.error) apiError = m.error;
          // Les morceaux d'un tour interrompu arrivent encore après la pause : ils ne changent plus l'état.
          if (m.parent_tool_use_id || m.aborted || interrupting) continue;
          for (const block of m.message?.content || []) {
            if (block.type === 'tool_use') {
              // Sa liste de tâches n'est pas une étape de travail : elle devient son avancement.
              if (PLAN_TOOLS.has(block.name)) {
                if (plan.use(block)) onEvent({ type: 'plan', todos: plan.list() });
                onEvent({ type: 'working', action: describeTool(block.name, block.input, here) });
              } else onEvent({ type: 'working', action: describeTool(block.name, block.input, here), log: 'step' });
            } else if (block.type === 'text' && block.text?.trim()) {
              // « Pourquoi » d'une demande : le dernier paragraphe, celui qui précède l'appel d'outil.
              said = firstLine(block.text.trim().split(/\n\s*\n/).pop(), 200);
              // Le texte complet va au journal de conversation ; sa première ligne devient l'activité affichée.
              onEvent({ type: 'said', text: block.text.trim() });
              onEvent({ type: 'working', action: firstLine(block.text, 90) || 'Réfléchit' });
            }
          }
        } else if (m.type === 'result') {
          armed = true;
          if (m.num_turns > 0) progressed = true;
          const ids = m.user_message_uuids || (m.user_message_uuid ? [m.user_message_uuid] : []);
          ids.forEach((u) => sent.delete(u));
          // Résultat d'une consigne annulée par un arrêt (le CLI l'a quand même fait passer par un tour interrompu) :
          // le membre est déjà arrêté, rien ne change.
          const late = ids.length > 0 && ids.every((u) => dropped.has(u));
          ids.forEach((u) => dropped.delete(u));
          const queued = m.queued_turn_count ?? 0;
          // Résultat sans identifiant (CLI ancien, résultat vide) : plus rien n'est attendu s'il n'annonce aucune suite.
          if (!ids.length && !queued) sent.clear();
          const more = queued > 0 || sent.size > 0;
          // '*' : tour interrompu sans identifiant connu (aucune consigne en cours de notre côté).
          const hits = ids.filter((u) => doomed.delete(u));
          const paused = hits.length > 0 || doomed.delete('*') || (!ids.length && doomed.size > 0);
          if (!ids.length) doomed.clear();
          // Une consigne qui n'attend plus de résultat ne peut plus être « interrompue ».
          for (const u of doomed) if (u !== '*' && !sent.has(u)) doomed.delete(u);
          interrupting = false;
          turnActive = more;
          onEvent({ type: 'cost', total: m.total_cost_usd || 0 });
          compactingNow(false);
          readContext();
          if (late && !paused) { apiError = null; said = ''; continue; }
          // Fin d'une pause café : ni compte rendu, ni changement d'état. Elle a réussi si la conversation a bien été
          // résumée (compact_boundary).
          const ours = ids.filter((u) => compactIds.delete(u));
          if (ours.length && ours.length === ids.length) {
            const ok = !paused && !!compactMeta && m.subtype === 'success' && !m.is_error;
            const why = paused ? 'Pause café interrompue.' : firstLine(String(m.errors?.[0] || m.result || '')) || 'La conversation n’a pas pu être résumée.';
            onEvent({ type: 'compacted', ok, before: compactMeta?.pre_tokens ?? null, after: compactMeta?.post_tokens ?? null, message: ok ? null : why, more });
            compactMeta = null; apiError = null; said = '';
            continue;
          }
          compactMeta = null;
          const report = typeof m.result === 'string' ? m.result.slice(0, REPORT_MAX) : null;
          if (paused) onEvent({ type: 'paused', more });
          // Un « success » peut porter is_error (limite d'usage, connexion expirée…) : c'est une erreur.
          else if (m.subtype === 'success' && !m.is_error) onEvent({ type: 'done', summary: firstLine(m.result) || 'Mission terminée', report, more });
          else {
            onEvent({ type: 'error', ...failure(m), report: report || (m.errors || []).join('\n').slice(0, REPORT_MAX) || null, more });
            resultError = true;
          }
          apiError = null;
          said = '';
        }
      }
    } catch (e) {
      // Après un résultat d'erreur déjà signalé, le SDK lève encore une erreur générique en anglais : on la tait.
      const repeated = resultError && /^Claude Code returned an error result/i.test(e?.message || '');
      if (!closed && !repeated) {
        const text = `${e?.message || ''}${stderrTail && !String(e?.message).includes(stderrTail.trim()) ? `\n${stderrTail}` : ''}`;
        if (resume && !progressed && RESUME_GONE.test(text)) resumeRejected = true;
        const missing = !existsSync(agent.worktreePath);
        onEvent({
          type: 'error',
          kind: missing ? 'missing-worktree' : resumeRejected ? 'resume-lost' : NETWORK.test(text) ? 'network' : null,
          message: missing ? `Le dossier de travail de ${agent.name} est introuvable : ${agent.worktreePath}`
            : resumeRejected ? 'La conversation précédente de ce membre est introuvable : la prochaine consigne démarrera une nouvelle session.'
              : firstLine(text) || 'Erreur de la session Claude',
          report: text.slice(-REPORT_MAX) || null,
        });
      }
    }
    turnActive = false;
    sent.clear();
    if (!closed) onEvent({ type: 'ended', resumeRejected });
  })();

  function release() {
    for (const p of pending.values()) p.resolve({ behavior: 'deny', message: 'Session fermée.' });
    pending.clear();
    input.end();
    q.close();
  }
  function close() {
    if (closed) return;
    closed = true;
    release();
  }

  return {
    decide(requestId, decision, note) {
      const p = pending.get(requestId);
      if (!p) return false;
      pending.delete(requestId);
      // Question : « refuser » veut dire que le chef le laisse choisir, ou qu'il répond par la consigne qui suit.
      if (p.questions) {
        p.resolve({ behavior: 'deny', message: note
          ? 'Le chef te répond dans le message qui suit : lis-le avant de continuer.'
          : 'Le chef te laisse choisir : prends l’option la plus raisonnable, dis laquelle dans ton compte rendu, et continue.' });
        return true;
      }
      if (decision === 'deny') {
        // La réponse du chef arrive comme un vrai message (juste après) : Claude se méfie, à raison, d'une consigne
        // glissée dans le résultat d'un outil.
        p.resolve({ behavior: 'deny', message: note
          ? 'Le chef met cette action en attente et t’envoie sa réponse dans le message qui suit : lis-la avant de continuer.'
          : 'Le chef a refusé cette action. Propose une autre approche.' });
      } else {
        if (decision === 'always' && p.recruiting) recruitFree = true;
        p.resolve({ behavior: 'allow', updatedInput: p.input, ...(decision === 'always' && p.suggestions.length ? { updatedPermissions: p.suggestions } : {}) });
      }
      return true;
    },
    // Réponse du chef à une question : answers associe le texte de chaque question à la réponse choisie ou écrite.
    answer(requestId, answers) {
      const p = pending.get(requestId);
      if (!p?.questions) return false;
      const out = {};
      for (const q of p.questions) {
        const v = answers?.[q.question];
        if (typeof v === 'string' && v.trim()) out[q.question] = v.trim().slice(0, 4000);
      }
      if (!Object.keys(out).length) return false;
      pending.delete(requestId);
      p.resolve({ behavior: 'allow', updatedInput: { ...p.input, answers: out } });
      return true;
    },
    pendingIds: () => [...pending.keys()],
    // Processus claude de la session : ce qu'il lance (serveur de développement…) est attribué au membre.
    pid: () => (child && child.exitCode === null ? child.pid : null),
    talk(content) { send(content); },
    // La pause café : /compact, envoyé comme un message (Claude Code exécute la commande). Il résume la conversation
    // pour libérer son contexte ; la fin de ce tour arrive comme « compacted », jamais comme un compte rendu.
    compact() {
      if (closed) return false;
      const uuid = randomUUID();
      compactIds.add(uuid);
      send(COMPACT_PROMPT, uuid);
      return true;
    },
    // Nouvelle autonomie en cours de session. Claude Code confirme le mode appliqué par un message d'état
    // (événement « mode ») : s'il refuse le mode auto, le bureau le voit et prévient le chef.
    async setMode(autonomy) {
      const mode = MODES[autonomy] || 'default';
      if (closed) return null;
      const seen = modeSeen;
      await q.setPermissionMode(mode);
      // Mode annoncé par Claude Code pendant l'appel : c'est lui qui compte (il peut différer du mode demandé).
      if (modeSeen === seen) { liveMode = mode; onEvent({ type: 'mode', mode }); }
      return liveMode;
    },
    isTurnActive: () => turnActive || pending.size > 0,
    // all : arrêt complet (le chef s'est trompé, il veut dire autre chose). Le tour en cours s'arrête et les
    // consignes encore en file sont annulées. Sinon, seul le tour en cours s'arrête.
    async pause({ all = false } = {}) {
      if (!turnActive && !pending.size) return { interrupted: false, stillQueued: 0, cancelled: 0 };
      const before = [...sent];
      interrupting = true;
      let receipt;
      try { receipt = await q.interrupt(all ? { cancelQueued: true } : undefined); } catch (e) { interrupting = false; throw e; }
      // Les consignes encore en file survivent à l'interruption (elles s'exécuteront ensuite) : seul le tour en cours s'arrête.
      const still = new Set(receipt?.still_queued || []);
      // Arrêt complet : le CLI annonce les consignes qu'il a annulées. Un CLI plus ancien les laisse en file : on
      // les retire une par une (s'il refuse pour celle d'un premier tour pas encore démarré, ce tour démarre interrompu).
      const gone = new Set(all ? (receipt?.cancelled || []).filter((u) => sent.has(u)) : []);
      if (all) {
        for (const u of before) {
          if (gone.has(u) || !still.has(u) || !sent.has(u) || typeof q.cancelAsyncMessage !== 'function') continue;
          if (await q.cancelAsyncMessage(u).catch(() => false)) gone.add(u);
        }
      }
      for (const u of gone) { sent.delete(u); doomed.delete(u); still.delete(u); dropped.add(u); }
      // Pause avant que le premier tour ait démarré : le CLI garde la consigne « en file » mais son tour démarre
      // déjà interrompu. C'est bien elle qu'on arrête.
      const head = before.find((u) => sent.has(u));
      if (!armed && head && still.has(head)) {
        doomed.add(head);
        return { interrupted: true, stillQueued: before.filter((u) => u !== head && still.has(u) && sent.has(u)).length, cancelled: gone.size };
      }
      const hit = before.filter((u) => sent.has(u) && !still.has(u));
      hit.forEach((u) => doomed.add(u));
      if (!before.length) doomed.add('*');
      else if (!hit.length) {
        interrupting = false;
        // Tout ce qui était envoyé a été annulé : aucun résultat ne viendra, plus rien n'est en cours.
        if (!sent.size) turnActive = false;
      }
      return { interrupted: hit.length > 0 || gone.size > 0 || !before.length, stillQueued: before.filter((u) => still.has(u) && sent.has(u)).length, cancelled: gone.size };
    },
    close,
    // La veille : la session se ferme avec tout ce que claude a lancé (serveur, navigateur de test…). L'arbre de
    // processus est arrêté avant claude : s'il partait d'abord, ce qu'il a lancé resterait orphelin, en mémoire.
    // Seulement au repos (rien ne s'écrit dans sa conversation) ; la session se tait, sa fin n'est pas une erreur.
    async closeTree() {
      if (closed) return;
      closed = true;
      const c = child;
      if (c && c.exitCode === null && !c.signalCode) await killTree(c.pid);
      release();
    },
    // Page /usage de Claude Code (limites de l'abonnement) : lue sans requête au modèle. API expérimentale du SDK.
    async usage() {
      const read = q.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET;
      return typeof read === 'function' && !closed ? read.call(q, { skipBehaviors: true }) : null;
    },
    // Ferme la session et attend la fin de claude.exe ; au-delà du délai, le processus et ses enfants sont tués.
    closeAndWait(ms = 2500) {
      close();
      const c = child;
      if (!c || c.exitCode !== null || c.signalCode) return Promise.resolve();
      return new Promise((resolve) => {
        const timer = setTimeout(() => {
          if (process.platform === 'win32') execFile('taskkill', ['/PID', String(c.pid), '/T', '/F'], { windowsHide: true }, () => resolve());
          else { try { c.kill('SIGKILL'); } catch { /* déjà terminé */ } resolve(); }
        }, ms);
        c.once('exit', () => { clearTimeout(timer); resolve(); });
      });
    },
  };
}
