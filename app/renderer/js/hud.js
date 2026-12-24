// Interface 2D : barre du haut, boîte « À traiter », fiche d'un membre (avancement et conversation), tâches (création, panneau), recrutement,
// projets, livraison d'un worktree, notifications.
import { STATES, STATE_ORDER, ROLES, AUTONOMY, AUTONOMY_SHORT, AUTO_HINT, CHROME_HINT, REFERENT_HINT, TRANSIENT, stateIcon, requestVerb, asksQuestion } from './data.js';
import { createAttachments, sendWith, CLIP, ATTACH_HINT, filesLabel } from './attach.js';
import { markdown, plainText } from './markdown.js';
import { createViewer, changeItemHtml, fileDiffHtml } from './viewer.js';
import { createBranches, ago } from './branches.js';
import { createProcessPanel } from './procpanel.js';
import { createRelecture, createControle, stampHtml } from './relpanel.js';
import { createSkillsPanel } from './skillspanel.js';
import { createArchivesPanel } from './archpanel.js';
import { createSupportPanel } from './supportpanel.js';
import { threadBlocks, patchThread, trackOpen, mergeEntries, turnStats, planHtml, statusHtml, quickReplies } from './conversation.js';
import { contextHtml, reloadOf, reloadHtml, reloadHint } from './fatigue.js';
import { univers, upperFirst, noms } from './univers/index.js';
import { formatHour, nightOf } from './heure.js';
import { inboxOf, unread, remindChoices } from './inbox.js';
import { createTableau, waitText } from './tableau.js';
import { createVisite, etapes } from './visite.js';

// Les mots qui nomment le lieu (« du secteur », « un lieu »…) viennent de l'univers.
const { place, zone } = univers.words;
// Les noms des services de l'univers (Mégapole : le Commissariat, le Bureau de contrôle).
const SVC = noms.services;

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const $ = (sel, root = document) => root.querySelector(sel);

// Règles de nommage des branches, d'après git check-ref-format.
export function branchProblem(b) {
  if (!b) return 'Donne un nom de branche, par exemple feat/export-csv.';
  if (/[\s~^:?*[\\]|\.\.|\/\/|@\{|\/\.|^[./-]|[/.]$|\.lock$/.test(b)) return 'Ce nom de branche n’est pas accepté par git. Exemple valide : feat/export-csv.';
  return '';
}

// Ce que demande un membre, en une phrase : en français pour les outils connus, sinon le titre de Claude Code.
const EXTRA_VERBS = { Lecture: 'Veut lire un fichier', Recherche: 'Veut chercher dans des fichiers', Plan: 'Propose un plan à valider' };
function askLine(r) {
  if (EXTRA_VERBS[r.tool]) return EXTRA_VERBS[r.tool];
  const verb = requestVerb(r);
  return verb.startsWith('Veut utiliser') ? r.title || verb : verb;
}
const ALWAYS_DEFAULT = 'Ne plus demander pour ce type d’action, jusqu’à la fin de sa session';

// Question de Claude en attente (outil AskUserQuestion) ; « simple » : une seule question à choix unique, à
// laquelle un clic sur une option répond.
export const questionOf = (a) => (a?.state === 'waiting' && a.request?.tool === 'Question' && a.request.questions?.length ? a.request : null);
const simpleQuestion = (r) => r.questions.length === 1 && !r.questions[0].multiSelect;
const FREE_HINT = 'Il prend l’option la plus raisonnable et te dit laquelle';
const STOP_HINT = 'Arrête net son travail (et annule tes messages qu’il n’a pas encore lus) : tu peux ensuite lui dire autre chose';

// Boutons d'action selon l'état : les mêmes dans la boîte « À traiter » et dans la fiche.
function decisionButtons(a) {
  const q = questionOf(a);
  if (q) {
    // Question simple : ses options directement ; sinon, la fiche pour répondre à chacune.
    return (simpleQuestion(q)
      ? q.questions[0].options.map((o, j) => `<button class="btn qa-quick" data-act="qa-pick" data-o="${j}"${o.description ? ` title="${esc(o.description)}"` : ''}>${esc(o.label)}</button>`).join('')
      : '<button class="btn" data-act="answer">Répondre</button>')
      + `<button class="btn ghost" data-act="deny" title="${FREE_HINT}">Choisis toi-même</button>`;
  }
  if (a.state === 'waiting' && a.request) {
    const r = a.request;
    const plan = r.tool === 'Plan';
    return `<button class="btn ok" data-act="approve">${plan ? 'Valider le plan' : 'Autoriser'}${r.defaultNo ? '' : ' <kbd>Y</kbd>'}</button>
    <button class="btn" data-act="deny">Refuser <kbd>N</kbd></button>
    ${r.noAlways ? '' : `<button class="btn ghost" data-act="always" title="${esc(r.alwaysLabel || ALWAYS_DEFAULT)}">Toujours</button>`}`;
  }
  if (a.state === 'error') {
    // Connexion, limite ou serveurs de Claude : rien à voir dans le code, ni d'erreur à faire corriger.
    const k = a.errorKind;
    if (k === 'auth') return '<button class="btn" data-act="check">Vérifier la connexion</button><button class="btn ghost" data-act="retry" title="Une fois claude reconnecté">Reprendre</button>';
    // Rien n'est programmé : le bouton relance tout de suite, il ne sert qu'une fois la limite réinitialisée.
    if (k === 'limit') return '<button class="btn ghost" data-act="retry" title="À cliquer une fois la limite de ton abonnement réinitialisée : la mission repart tout de suite">Reprendre maintenant</button>';
    if (TRANSIENT.has(k)) return '<button class="btn" data-act="retry" title="Problème passager de Claude : relancer la mission là où elle s’est arrêtée">Relancer</button>';
    if (k === 'missing-worktree') return '<button class="btn" data-act="release">Libérer le poste</button>';
    if (k === 'resume-lost') return '<button class="btn" data-act="retry" title="Repartir sur une nouvelle conversation, à partir de ce qui est déjà dans son worktree">Nouvelle conversation</button>';
    return '<button class="btn" data-act="see">Voir le problème</button><button class="btn ghost" data-act="retry">Relancer</button>';
  }
  // Une question posée en texte : on y répond. Voir son travail et livrer passent par sa fiche (« Livrer », en pause ou
  // son travail terminé) ou le panneau de la tâche (un clic sur la carte ouvre la fiche).
  if (asksQuestion(a)) return '<button class="btn" data-act="answer">Lire et répondre</button>';
  return '';
}

// ---------- Limites d'utilisation de l'abonnement claude.ai ----------
// Dans la barre du haut : les deux fenêtres principales, plus les autres seulement quand elles approchent de la limite.
const PRIMARY_WINDOWS = ['five_hour', 'seven_day'];
const SHORT_LABELS = { five_hour: 'Session', seven_day: 'Semaine', seven_day_opus: 'Opus', seven_day_sonnet: 'Sonnet' };
const LEVEL_RANK = { none: 0, ok: 1, warn: 2, danger: 3 };
const num = (v) => { const n = typeof v === 'string' && v.trim() ? Number(v) : v; return typeof n === 'number' && Number.isFinite(n) ? n : null; };
// Date en millisecondes ; accepte aussi des secondes ou une date ISO, au cas où.
function msOf(v) {
  if (typeof v === 'string' && v.trim() && !Number.isFinite(Number(v))) { const t = Date.parse(v); return Number.isFinite(t) ? t : null; }
  const n = num(v);
  return n == null || n <= 0 ? null : n < 1e12 ? n * 1000 : n;
}
const pctText = (p) => `${Math.round(p)} %`;
const hhmm = (ts) => new Date(ts).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
function dayDiff(ts, now) {
  const a = new Date(now); a.setHours(0, 0, 0, 0);
  const b = new Date(ts); b.setHours(0, 0, 0, 0);
  return Math.round((b - a) / 86400000);
}
// Heure locale en français : « à 19:40 », « demain à 03:00 », « lundi 17 à 09:00 » (prep : « à » ou « vers » ;
// short : « lun. », pour la barre du haut ; le numéro du jour n'y apparaît qu'au-delà d'une semaine).
function when(ts, now, prep = 'à', short = false) {
  const d = dayDiff(ts, now);
  const fmt = short ? { weekday: 'short', ...(d > 1 && d < 7 ? {} : { day: 'numeric' }) } : { weekday: 'long', day: 'numeric' };
  const day = d === 0 ? '' : d === 1 ? 'demain ' : d === -1 ? 'hier ' : `${new Date(ts).toLocaleDateString('fr-FR', fmt)} `;
  return `${day}${prep} ${hhmm(ts)}`;
}

// Limites envoyées par le cœur, relues prudemment : null quand elles ne sont pas disponibles (clé API, Bedrock…).
function normLimits(l) {
  if (!l || typeof l !== 'object') return null;
  // Un blocage en cours reste affiché même si les limites ne sont plus lisibles.
  const activeBlock = l.block && typeof l.block === 'object' && (msOf(l.block.until) || 0) > Date.now();
  if (l.available !== true && !activeBlock) return null;
  const windows = (Array.isArray(l.windows) ? l.windows : []).filter((w) => w && typeof w === 'object').map((w) => {
    const key = w.key == null ? '' : String(w.key);
    const label = typeof w.label === 'string' && w.label.trim() ? w.label : key || 'Limite';
    const pct = num(w.pct);
    return { key, label, short: SHORT_LABELS[key] || label, pct: pct == null ? null : Math.max(0, pct), resetsAt: msOf(w.resetsAt), status: typeof w.status === 'string' ? w.status : null };
  });
  const o = l.overage && typeof l.overage === 'object' ? l.overage : {};
  const until = l.block && typeof l.block === 'object' ? msOf(l.block.until) : null;
  return {
    windows, updatedAt: msOf(l.updatedAt),
    overage: { inUse: o.inUse === true, label: typeof o.label === 'string' ? o.label : '' },
    block: until ? { until, reason: typeof l.block.reason === 'string' ? l.block.reason.trim().replace(/\.+$/, '') : '' } : null,
  };
}

// Niveau d'une fenêtre : normal < 70 %, attention de 70 à 89 %, danger à partir de 90 % ou si Claude refuse déjà.
// Une fenêtre dont la remise à zéro est passée n'a plus de pourcentage fiable tant qu'on n'a pas actualisé.
function windowView(w, now) {
  const expired = w.resetsAt != null && w.resetsAt <= now;
  const pct = expired ? null : w.pct;
  const level = expired ? 'none' : w.status === 'rejected' ? 'danger'
    : pct == null ? (w.status === 'allowed_warning' ? 'warn' : 'none') : pct >= 90 ? 'danger' : pct >= 70 || w.status === 'allowed_warning' ? 'warn' : 'ok';
  return { ...w, pct, expired, level };
}

// Fenêtres visibles dans la barre (au plus max) : en cas de trop-plein, les plus proches de la limite restent.
function shownWindows(wins, max) {
  let shown = wins.filter((w) => PRIMARY_WINDOWS.includes(w.key) || LEVEL_RANK[w.level] >= LEVEL_RANK.warn);
  if (!shown.length) shown = wins;
  if (shown.length <= max) return shown;
  const keep = new Set([...shown].sort((a, b) => LEVEL_RANK[b.level] - LEVEL_RANK[a.level]).slice(0, max));
  return shown.filter((w) => keep.has(w));
}

const windowWord = (w) => (w.expired ? 'à actualiser' : w.status === 'rejected' ? 'limite atteinte' : w.pct == null ? 'inconnu' : pctText(w.pct));

function windowLine(w, now) {
  if (w.expired) return `${w.label} : remise à zéro faite ${when(w.resetsAt, now)}, pourcentage à actualiser`;
  const used = w.status === 'rejected' ? `limite atteinte${w.pct == null ? '' : ` (${pctText(w.pct)})`}`
    : w.pct == null ? 'pourcentage inconnu' : `${pctText(w.pct)} utilisés`;
  return `${w.label} : ${used}${w.resetsAt ? `, remise à zéro ${when(w.resetsAt, now)}` : ''}`;
}

// ---------- Nettoyage d'un poste : worktree et branche ----------
// Mêmes règles dans « Libérer » et dans le panneau du projet ; le cœur refuse de toute façon ce qui ferait perdre du travail.
const count = (v) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0; };
// Compte lu par le cœur, ou null s'il n'a pas pu l'être (ou s'il manque) : à traiter comme « à risque ».
const known = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : count(v));
const listOf = (v) => (Array.isArray(v) ? v.filter((x) => x != null) : []);
const changesText = (n) => `${n} changement${n > 1 ? 's' : ''} non commité${n > 1 ? 's' : ''}`;
const folderOf = (p) => String(p || '').split(/[\\/]+/).filter(Boolean).pop() || String(p || '');
const unpushedOf = (i) => known(i.unpushed);
const commitsText = (n, tail) => `${n} commit${n > 1 ? 's' : ''} jamais poussé${n > 1 ? 's' : ''}${tail ? ` ni fusionné${n > 1 ? 's' : ''}` : ''}`;
const strayText = (n) => `${n} commit${n > 1 ? 's' : ''} sur aucune branche`;
const ignoredText = (n) => `${n} fichier${n > 1 ? 's' : ''} ignoré${n > 1 ? 's' : ''} par git`;
const andList = (xs) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} et ${xs[xs.length - 1]}` : xs[0] || '');

// Ce que la suppression du dossier ferait perdre, une entrée par raison. Chacune demande « Supprimer quand même »
// (option force du cœur). html : ligne d'avertissement, déjà échappée ; short : pour le message d'erreur.
function worktreeRisks(i) {
  const out = [];
  const exists = i.exists !== false;
  const files = known(i.files);
  if (exists && files == null) out.push({ short: 'un état illisible', html: 'Son état n’a pas pu être lu : des changements pourraient être perdus.' });
  else if (files) out.push({ short: changesText(files), html: `${changesText(files)} ${files > 1 ? 'seront perdus' : 'sera perdu'}.` });
  // Commits faits sur une HEAD détachée : seule la HEAD du worktree les retient, ils partent avec lui.
  const stray = known(i.strayCommits);
  if (stray == null) out.push({ short: 'des commits non vérifiés', html: 'Impossible de vérifier s’il a des commits sur aucune branche : certains pourraient être perdus.' });
  else if (stray) out.push({ short: strayText(stray), html: `${strayText(stray)} (HEAD détachée) : ${stray > 1 ? 'ils seraient perdus' : 'il serait perdu'}.` });
  const ignored = count(i.ignored);
  if (ignored) {
    const sample = listOf(i.ignoredSample).map(String).filter(Boolean).slice(0, 5);
    const rest = ignored - sample.length;
    const names = sample.length ? ` : ${sample.map((p) => `<code>${esc(p)}</code>`).join(', ')}${rest > 0 ? ` et ${rest} autre${rest > 1 ? 's' : ''}` : ''}` : '';
    out.push({ short: ignoredText(ignored), html: `${ignoredText(ignored)} ${ignored > 1 ? 'seront supprimés' : 'sera supprimé'}${names}.` });
  }
  if (i.submodules) out.push({ short: 'des sous-modules', html: 'Il contient des sous-modules git : leur contenu est supprimé sans vérification.' });
  return out;
}
// Signature de ce qui serait perdu : une case « Supprimer quand même » cochée avant une erreur
// n'est reprise que si rien de nouveau n'est apparu depuis.
const riskSig = (i) => JSON.stringify([worktreeRisks(i).map((r) => r.short), !!i.canDeleteBranch, i.unpushed ?? null, i.upstream ?? null]);

// Pourquoi supprimer la branche ferait perdre du travail (phrase complète).
function branchRiskLine(i) {
  const n = unpushedOf(i);
  if (n) return `${commitsText(n, true)} : ${n > 1 ? 'ils seraient perdus' : 'il serait perdu'}.`;
  if (!i.upstream) return 'Branche jamais poussée ni fusionnée : ses commits seraient perdus.';
  if (n == null) return 'Impossible de vérifier ce qui a été poussé : du travail pourrait être perdu.';
  return 'Branche ni fusionnée ni à jour sur le remote : du travail pourrait être perdu.';
}
// Résumés courts pour la liste des worktrees conservés.
function worktreeStatus(i) {
  const exists = i.exists !== false;
  const files = known(i.files), stray = known(i.strayCommits), ignored = count(i.ignored);
  const issues = [
    exists && (files == null ? 'état illisible' : files && changesText(files)),
    stray == null ? 'commits hors branche non vérifiés' : stray && `${stray} commit${stray > 1 ? 's' : ''} hors branche`,
    ignored && `${ignored} fichier${ignored > 1 ? 's' : ''} ignoré${ignored > 1 ? 's' : ''}`,
    i.submodules && 'sous-modules',
  ].filter(Boolean);
  const head = [i.locked && 'verrouillé', !exists && 'dossier déjà supprimé'].filter(Boolean);
  return [...head, ...(issues.length || !exists ? issues : ['propre'])].join(' · ');
}
// Dans le panneau d'une tâche : ce qu'il reste à livrer (une branche neuve n'est pas « fusionnée », elle est vide).
function deliveryStatus(i) {
  const files = known(i.files), unpushed = unpushedOf(i);
  const parts = [];
  if (i.exists === false) parts.push('dossier introuvable');
  else if (files == null) parts.push('état illisible');
  else if (files) parts.push(changesText(files));
  if (unpushed) parts.push(`${unpushed} commit${unpushed > 1 ? 's' : ''} à pousser`);
  if (!parts.length) parts.push(i.upstream ? 'à jour sur le remote' : 'rien à livrer pour l’instant');
  if (i.locked) parts.unshift('verrouillé');
  return parts.join(' · ');
}
function branchStatus(i) {
  if (!i.branch) return '';
  if (i.isBase) return 'branche de base';
  if (i.branchExists === false) return 'branche introuvable';
  if (i.canDeleteBranch) return i.merged ? 'branche fusionnée' : 'branche poussée';
  const n = unpushedOf(i);
  return n ? commitsText(n) : !i.upstream ? 'branche jamais poussée' : n == null ? 'branche : état inconnu' : 'branche pas à jour sur le remote';
}

// Cases à cocher. withWorktree : la case « Supprimer le dossier » est proposée (retrait d'un worktree de sa
// tâche) ; sinon la suppression du worktree est acquise (panneau du projet). keep : choix à reprendre après une erreur.
// Un worktree verrouillé (git worktree lock) n'est jamais supprimé ; la branche de base du projet non plus.
// wtLabel : libellé de la case du dossier (la libération d'un membre parle de « fermer son worktree »).
const WT_LABEL = 'Supprimer aussi le dossier du worktree';
function cleanupHtml(i, { withWorktree, keep = {}, path = '', branch = '', wtLabel = WT_LABEL }) {
  const exists = i.exists !== false;
  const locked = !!i.locked;
  const where = i.worktreePath || i.path || path;
  const br = i.branch || branch;
  const canDel = !!i.canDeleteBranch;
  const risks = locked ? [] : worktreeRisks(i);
  const sig = riskSig(i);
  // Les « Supprimer quand même » ne restent cochés que si ce qui serait perdu n'a pas changé.
  const sameRisks = keep.sig == null || keep.sig === sig;
  const wtOn = !locked && (withWorktree ? (keep.removeWorktree ?? (exists && !risks.length)) : true);
  const brWant = keep.deleteBranch ?? canDel;
  const branchHtml = !br || locked ? ''
    : i.isBase ? `<p class="muted small"><code>${esc(br)}</code> est la branche de base du projet : jamais supprimée.</p>`
      : i.branchExists === false ? `<p class="muted small">La branche <code>${esc(br)}</code> n’existe plus.</p>`
        : `<label class="check"><input type="checkbox" name="deleteBranch" data-want="${brWant ? '1' : ''}" ${wtOn && brWant ? 'checked' : ''}> Supprimer aussi la branche locale <code>${esc(br)}</code></label>
    ${canDel ? `<p class="muted small sub">${i.merged ? 'Déjà fusionnée' : 'Poussée et à jour'} : rien ne sera perdu.</p>`
    : `<p class="warn small sub">${esc(branchRiskLine(i))}</p>
    <label class="check sub"><input type="checkbox" name="forceBranch" ${keep.forceBranch && sameRisks ? 'checked' : ''}> Supprimer quand même</label>`}`;
  return `<fieldset class="cleanup" data-sig="${esc(sig)}">
    <legend class="sr-only">${withWorktree ? 'Son worktree et sa branche' : 'Suppression du worktree'}</legend>
    ${withWorktree ? `<label class="check"><input type="checkbox" name="removeWorktree" ${wtOn ? 'checked' : ''} ${locked ? 'disabled' : ''}> ${esc(wtLabel)}</label>` : ''}
    ${where ? `<p class="muted small sub cl-path"><code>${esc(where)}</code></p>` : ''}
    ${locked ? `<p class="warn small sub">Verrouillé avec git worktree lock : il ne peut pas être supprimé${withWorktree ? ' et reste en place' : ''}. Déverrouille-le d’abord (git worktree unlock).</p>`
    : `${exists ? '' : `<p class="muted small sub">Le dossier n’existe déjà plus : ${withWorktree ? 'la case' : 'la suppression'} nettoie seulement la trace qu’en garde git.</p>`}
    ${risks.map((r) => `<p class="warn small sub">${r.html}</p>`).join('')}
    ${risks.length ? `<label class="check sub"><input type="checkbox" name="force" ${keep.force && sameRisks ? 'checked' : ''}> Supprimer quand même</label>` : ''}`}
    ${branchHtml}
  </fieldset>`;
}

// La branche ne se supprime qu'avec le worktree ; chaque « Supprimer quand même » ne s'active qu'avec sa case.
function wireCleanup(box, onChange) {
  const q = (n) => box.querySelector(`input[name="${n}"]`);
  const wt = q('removeWorktree'), force = q('force'), br = q('deleteBranch'), fb = q('forceBranch');
  let want = !!br?.dataset.want;
  const sync = () => {
    const on = wt ? wt.checked : true;
    if (force) force.disabled = !on;
    if (br) { br.disabled = !on; br.checked = on && want; }
    if (fb) fb.disabled = !br?.checked;
    onChange?.();
  };
  wt?.addEventListener('change', sync);
  br?.addEventListener('change', () => { want = br.checked; sync(); });
  force?.addEventListener('change', () => onChange?.());
  fb?.addEventListener('change', () => onChange?.());
  sync();
}

function readCleanup(box) {
  const q = (n) => box?.querySelector(`input[name="${n}"]`);
  const wt = q('removeWorktree');
  const removeWorktree = wt ? wt.checked : !!box;
  const deleteBranch = removeWorktree && !!q('deleteBranch')?.checked;
  return { removeWorktree, force: removeWorktree && !!q('force')?.checked, deleteBranch, forceBranch: deleteBranch && !!q('forceBranch')?.checked };
}

function cleanupProblem(i, o, withWorktree, wtLabel = WT_LABEL) {
  if (o.removeWorktree && i.locked) {
    return { field: '', msg: 'Ce worktree est verrouillé (git worktree lock) : déverrouille-le d’abord (git worktree unlock) pour le supprimer.' };
  }
  const risks = worktreeRisks(i);
  if (o.removeWorktree && risks.length && !o.force) {
    return { field: 'force', msg: `Ce worktree a ${andList(risks.map((r) => r.short))} : coche « Supprimer quand même » pour le supprimer malgré tout${withWorktree ? `, ou décoche « ${wtLabel} »` : ''}.` };
  }
  if (o.deleteBranch && !i.isBase && i.branchExists !== false && !i.canDeleteBranch && !o.forceBranch) {
    return { field: 'forceBranch', msg: 'Cette branche porte du travail jamais poussé ni fusionné : coche « Supprimer quand même » pour accepter de le perdre, ou garde la branche.' };
  }
  return null;
}

function worktreeSummary(res, k) {
  const name = folderOf(k.path);
  if (!res?.worktreeRemoved) return `Le worktree ${name} n’a pas été supprimé.`;
  return `Worktree ${name} supprimé${k.branch ? `, branche ${k.branch} ${res.branchDeleted ? 'supprimée' : 'conservée'}` : ''}.`;
}

// Retrait d'un worktree de sa tâche : supprimé, ou laissé sur le disque (worktrees conservés du projet).
function detachSummary(res, w) {
  const name = `${w.projectName || 'dépôt'} (${folderOf(w.path)})`;
  if (!res?.detached) return `Le worktree ${name} reste dans la tâche.`;
  if (!res.worktreeRemoved) return `Le worktree ${name} a quitté la tâche. Son dossier reste dans les worktrees conservés du projet.`;
  return `Worktree ${name} retiré et supprimé${w.branch ? `, branche ${w.branch} ${res.branchDeleted ? 'supprimée' : 'conservée'}` : ''}.`;
}

// Départ d'un membre : son worktree reste à la tâche, ou il est fermé (avec sa branche), et la tâche close.
function releaseSummary(res, name, taskName) {
  const who = `${res?.name || name} a quitté son poste.`;
  if (res?.noWorktree) return `${who} Son dossier de notes est supprimé.`;
  if (!res?.detached) return `${who} Son worktree reste dans la tâche « ${res?.taskName || taskName} ».`;
  const br = res.branch ? `, branche ${res.branch} ${res.branchDeleted ? 'supprimée' : 'conservée'}` : '';
  return `${who} Son worktree ${folderOf(res.path || res.worktreePath)} est fermé et supprimé${br}.${res.taskClosed ? ` Tâche « ${res.taskName || taskName} » close.` : ''}`;
}

function closeSummary(res, info) {
  const released = listOf(res?.released).map(String);
  const removed = listOf(res?.removedWorktrees);
  const kept = listOf(res?.keptWorktrees).filter((k) => typeof k !== 'object' || k.reason !== null);
  const parts = [`Tâche ${res?.name || info.name} close.`];
  if (released.length) parts.push(`${released.length > 1 ? 'Membres libérés' : 'Membre libéré'} : ${released.join(', ')}.`);
  if (removed.length) parts.push(`${removed.length} worktree${removed.length > 1 ? 's' : ''} supprimé${removed.length > 1 ? 's' : ''}.`);
  if (kept.length) {
    const shown = kept.slice(0, 3).map((k) => (typeof k === 'object' ? `${folderOf(k.path)}${k.reason ? ` (${k.reason})` : ''}` : folderOf(k)));
    parts.push(`${kept.length > 1 ? 'Worktrees gardés' : 'Worktree gardé'} : ${shown.join(', ')}${kept.length > 3 ? ` et ${kept.length - 3} autre${kept.length > 4 ? 's' : ''}` : ''}.`);
  }
  parts.push('Les branches sont intactes.');
  return parts.join(' ');
}

function unplugSummary(res, info) {
  const released = listOf(res?.released).map(String);
  const removed = listOf(res?.removedWorktrees);
  const kept = listOf(res?.keptWorktrees);
  const parts = [`Projet ${res?.name || info.name} débranché.`];
  if (released.length) parts.push(`${released.length > 1 ? 'Membres libérés' : 'Membre libéré'} : ${released.join(', ')}.`);
  const tasks = listOf(res?.tasks).map(String);
  if (tasks.length) parts.push(`${tasks.length > 1 ? 'Ses worktrees ont quitté les tâches' : 'Son worktree a quitté la tâche'} ${andList(tasks.map((x) => `« ${x} »`))}.`);
  if (removed.length) parts.push(`${removed.length} worktree${removed.length > 1 ? 's' : ''} supprimé${removed.length > 1 ? 's' : ''}.`);
  if (kept.length) {
    const shown = kept.slice(0, 3).map((k) => (typeof k === 'object' ? `${folderOf(k.path)}${k.reason ? ` (${k.reason})` : ''}` : folderOf(k)));
    parts.push(`${kept.length > 1 ? 'Worktrees gardés' : 'Worktree gardé'} : ${shown.join(', ')}${kept.length > 3 ? ` et ${kept.length - 3} autre${kept.length > 4 ? 's' : ''}` : ''}.`);
  }
  // Avertissements du cœur (dossier encore ouvert ailleurs, dossier à supprimer à la main…).
  for (const w of [res?.warning, ...listOf(res?.warnings)]) {
    const t = typeof w === 'string' ? w.trim() : '';
    if (t) parts.push(`${t[0].toUpperCase()}${t.slice(1)}${/[.!?…]$/.test(t) ? '' : '.'}`);
  }
  parts.push('Ton dépôt et ses branches sont intacts.');
  return parts.join(' ');
}

export function createHud(root, { projects, tasks, onDecision, onSelect, onPersonAction, onRecruit, hasFreeDesk, onRefreshUsage, onNewTask, onProjects, onLoadConversation, onAnswer, onBranches, onProcesses, onTheme, onNotifications, onArchives, onSkills, onMarkRead, onTableau, onTaskWait, onHour, surfaces = [], current = null, onUnivers, onStop = null }) {
  // La barre du haut : le tableau des tâches, les limites, « + Tâche » et « + Recruter » ; le reste dans le menu ⋯.
  root.innerHTML = `
    <header class="topbar panel">
      <div class="brand"><strong>${esc(univers.words.brand)}</strong><span class="muted" id="team-size"></span></div>
      <button class="btn tb-open" id="btn-tableau" title="Toutes les tâches en 2D : où elles en sont, leurs membres, ce qu’elles attendent (touche T)">▦ Tableau <kbd>T</kbd></button>
      <div class="top-fill"></div>
      <div class="top-right"><span id="mode-chip"></span>
        <div class="hour"><button class="btn ghost hour-btn" id="btn-hour" aria-haspopup="dialog" aria-expanded="false" aria-controls="hour-pop"></button>
          <div class="hour-pop panel hidden" id="hour-pop" role="dialog" aria-label="Heure du monde">
            <div class="hour-head"><label for="hour-range">Heure du monde</label><output id="hour-val" for="hour-range"></output></div>
            <input type="range" id="hour-range" min="0" max="24" step="0.25">
            <div class="hour-ticks" aria-hidden="true"><span>0 h</span><span>6 h</span><span>12 h</span><span>18 h</span><span>24 h</span></div>
            <div class="hour-foot"><button type="button" class="btn small-btn" id="hour-now">Maintenant</button><span class="muted small" id="hour-mode"></span></div>
            <p class="muted small">La scène suit cette heure. L’interface claire ou sombre se règle dans le menu ⋯.</p>
          </div></div><span class="cost" id="cost-box" title="Estimation calculée par Claude Code, pas une facture"><span class="hide-tight">Aujourd’hui </span><strong id="cost">0,00 $</strong></span><span class="usage hidden" id="usage" role="button" tabindex="0" aria-label="Limites d’utilisation"></span>
        <button class="btn" id="btn-task">+ Tâche</button>
        <button class="btn primary" id="btn-recruit">+ Recruter</button>
        <div class="more">
          <button class="btn ghost more-btn" id="btn-more" aria-haspopup="true" aria-expanded="false" title="Projets, processus, branches, archives, réglages">⋯<span class="badge" id="more-count"></span></button>
          <div class="more-menu panel hidden" id="more-menu" role="menu">
            <button class="more-item" role="menuitem" id="btn-projects" title="Dépôts git branchés, worktrees conservés">Projets</button>
            <button class="more-item" role="menuitem" id="btn-procs" title="Ce qui tourne sur tes projets : lancer, voir le résultat, arrêter">Processus <span class="badge" id="procs-count"></span></button>
            <button class="more-item" role="menuitem" id="btn-branches" title="Tous les worktrees : avance et retard sur la branche principale, état du remote, pull requests">Branches</button>
            <button class="more-item" role="menuitem" id="btn-skills" title="Les skills Claude Code importés dans le Bureau : pour les membres, et comme méthode de relecture">Skills</button>
            <button class="more-item" role="menuitem" id="btn-archives" title="Les tâches closes : leurs fiches, leurs pull requests, leurs conversations">Archives</button>
            <hr>
            <button class="more-item" role="menuitem" id="btn-notify" aria-pressed="true"></button>
            <button class="more-item" role="menuitem" id="btn-theme" aria-pressed="false"></button>
            <button class="more-item" role="menuitem" id="btn-visite" title="Une minute pour découvrir le Bureau : tâches, membres, demandes, services">Visite guidée</button>
            ${surfaces.length > 1 ? `<hr><span class="more-head">Univers</span>${surfaces.map((u) => `<button class="more-item" role="menuitemradio" aria-checked="${u.id === current}" data-univers="${esc(u.id)}" title="${u.id === current ? 'L’univers ouvert' : `Passer dans l’univers ${esc(u.name)} : les mêmes tâches et les mêmes membres, un autre décor`}">${u.id === current ? '✓ ' : ''}${esc(u.name)}</button>`).join('')}` : ''}
            ${onStop ? '<hr><button class="more-item" role="menuitem" id="btn-stop" title="Arrêter le serveur du Bureau, ses sessions et ce qu’il a lancé (il se relance par /workspace:open dans Claude Code)">⏻ Arrêter le Bureau</button>' : ''}
          </div></div></div>
    </header>
    <aside class="inbox panel"><div id="inbox-list"></div></aside>
    <div class="left-col"><aside class="person panel hidden" id="person"></aside><div class="legend panel" id="legend"></div></div>
    <div class="toasts" id="toasts" role="status"></div>
    <div class="tooltip hidden" id="tooltip"></div>
    <div class="modal hidden" id="modal"></div>`;
  // Légende sous la fiche (jamais par-dessus) ; repliable, et le choix est retenu. Une fiche ouverte la replie pour lui
  // laisser la place : elle se déplie alors à la demande (legendPeek), sans changer le choix retenu.
  const legend = $('#legend', root);
  let legendFolded = false, legendPeek = false;
  try { legendFolded = localStorage.getItem('bureau.legende') === 'repliee'; } catch { /* stockage indisponible */ }
  const personOpen = () => !$('#person', root).classList.contains('hidden');
  function drawLegend(focus) {
    const folded = personOpen() ? !legendPeek : legendFolded;
    legend.classList.toggle('folded', folded);
    legend.innerHTML = folded
      ? '<button type="button" class="btn ghost small-btn" data-legend aria-expanded="false" title="Afficher la légende et les raccourcis clavier">? Légende</button>'
      : STATE_ORDER.map((s) => `<span>${stateIcon(s, 16)} ${STATES[s].label}</span>`).join('')
        + '<p class="hint">Glisser : se déplacer · Molette : zoom · Clic : ouvrir la fiche · Tab : demande suivante · Y / N : répondre · T : tableau des tâches · Espace : vue d’ensemble · Clic sur l’enseigne d’une tâche : la gérer</p>'
        + '<button type="button" class="icon-btn legend-x" data-legend aria-expanded="true" aria-label="Replier la légende" title="Replier la légende">×</button>';
    const toggle = $('[data-legend]', legend);
    toggle.addEventListener('click', () => {
      if (personOpen()) legendPeek = !legendPeek;
      else {
        legendFolded = !legendFolded;
        try { localStorage.setItem('bureau.legende', legendFolded ? 'repliee' : 'depliee'); } catch { /* stockage indisponible */ }
      }
      drawLegend(true);
    });
    if (focus) toggle.focus();
  }
  drawLegend();
  $('#btn-recruit', root).addEventListener('click', () => openRecruit());
  $('#btn-task', root).addEventListener('click', (e) => { e.currentTarget.blur(); onNewTask(); });
  $('#btn-tableau', root).addEventListener('click', (e) => { e.currentTarget.blur(); onTableau?.(); });
  // Le menu ⋯ : il se ferme au choix d'une entrée, à un clic ailleurs ou avec Échap.
  const moreBtn = $('#btn-more', root), moreMenu = $('#more-menu', root);
  function setMenu(open) {
    moreMenu.classList.toggle('hidden', !open);
    moreBtn.setAttribute('aria-expanded', String(open));
    if (open) moreMenu.querySelector('.more-item')?.focus();
  }
  moreBtn.addEventListener('click', (e) => { e.stopPropagation(); setMenu(moreMenu.classList.contains('hidden')); });
  document.addEventListener('click', (e) => { if (!moreMenu.classList.contains('hidden') && !moreMenu.contains(e.target)) setMenu(false); });
  moreMenu.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); setMenu(false); moreBtn.focus(); return; }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const items = [...moreMenu.querySelectorAll('.more-item')];
    const i = items.indexOf(document.activeElement);
    items[(i + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus();
  });
  const menuItem = (id, fn) => $(id, root).addEventListener('click', (e) => { e.currentTarget.blur(); setMenu(false); fn?.(); });
  menuItem('#btn-projects', onProjects);
  menuItem('#btn-branches', onBranches);
  menuItem('#btn-procs', onProcesses);
  menuItem('#btn-archives', onArchives);
  menuItem('#btn-skills', onSkills);
  menuItem('#btn-theme', onTheme);
  menuItem('#btn-notify', onNotifications);
  menuItem('#btn-visite', () => startVisite());
  if (onStop) menuItem('#btn-stop', onStop);
  for (const b of moreMenu.querySelectorAll('[data-univers]')) {
    b.addEventListener('click', (e) => { e.currentTarget.blur(); setMenu(false); if (b.dataset.univers !== current) onUnivers?.(b.dataset.univers); });
  }
  // L'heure du monde : le bouton montre l'heure de la scène ; il ouvre le curseur (et « Maintenant », l'heure du PC).
  const hourBtn = $('#btn-hour', root), hourPop = $('#hour-pop', root), hourRange = $('#hour-range', root);
  let hourDragging = false;
  function setHourPop(open) {
    hourPop.classList.toggle('hidden', !open);
    hourBtn.setAttribute('aria-expanded', String(open));
    if (open) hourRange.focus();
  }
  hourBtn.addEventListener('click', (e) => { e.stopPropagation(); setHourPop(hourPop.classList.contains('hidden')); });
  document.addEventListener('click', (e) => { if (!hourPop.classList.contains('hidden') && !hourPop.contains(e.target) && e.target !== hourBtn) setHourPop(false); });
  hourPop.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); setHourPop(false); hourBtn.focus(); } });
  hourRange.addEventListener('input', () => { hourDragging = true; onHour?.(Number(hourRange.value)); });
  hourRange.addEventListener('change', () => { hourDragging = false; });
  $('#hour-now', root).addEventListener('click', () => onHour?.(null));
  // L'heure montrée. mode : 'manual' (réglée à la main), 'pc' (celle du PC) ou 'default' (celle de l'univers, tant
  // que le chef n'a rien choisi).
  function setHour(hour, mode) {
    const text = formatHour(hour), dark = nightOf(hour) >= 0.5;
    const how = mode === 'manual' ? 'réglée à la main' : mode === 'default' ? `l’heure par défaut ${univers.words.place?.of ?? 'de cet univers'}` : 'l’heure de ton PC';
    hourBtn.textContent = `${dark ? '☾' : '☀'} ${text}`;
    hourBtn.title = `Heure du monde : ${text}, ${how}. Clic : la régler`;
    hourBtn.classList.toggle('manual', mode === 'manual');
    $('#hour-val', root).textContent = text;
    $('#hour-mode', root).textContent = upperFirst(how);
    $('#hour-now', root).disabled = mode === 'pc';
    if (!hourDragging) hourRange.value = String(Math.round(hour * 4) / 4);
  }
  // Notifications : 🔔 activées, 🔕 coupées. perm : autorisation du navigateur (mode navigateur).
  function setNotifyButton(on, perm = 'granted') {
    const b = $('#btn-notify', root);
    const blocked = on && perm && perm !== 'granted';
    b.textContent = on && !blocked ? '🔔 Notifications activées' : blocked ? '🔕 Notifications à autoriser' : '🔕 Notifications coupées';
    b.title = !on ? 'Clique pour être prévenu quand un membre attend ta réponse, est bloqué ou te pose une question'
      : blocked ? 'Notifications activées, mais pas encore autorisées par le navigateur : clique pour les autoriser'
        : 'Quand le Bureau n’est pas au premier plan, tu es prévenu de ce qui t’attend (demande, question, blocage) : clique pour les couper';
    b.setAttribute('aria-pressed', String(on && !blocked));
  }
  // L'interface claire ou sombre (la scène, elle, suit l'heure du monde) : la lune propose le sombre, le soleil le clair.
  function setThemeButton(dark) {
    const b = $('#btn-theme', root);
    b.textContent = dark ? '☀️ Interface claire' : '🌙 Interface sombre';
    b.title = dark ? 'Passer l’interface en clair (la scène suit l’heure du monde)' : 'Passer l’interface en sombre (la scène suit l’heure du monde)';
    b.setAttribute('aria-pressed', String(dark));
  }

  // Mode des sessions : simulées (claude non connecté) ou vraies sessions Claude.
  // « Vérifier la connexion » reste proposé en vraies sessions : la connexion peut expirer en cours de route.
  let curMode = 'simulated', authMethod = 'none', billings = [];
  // Connexions couvertes par un abonnement claude.ai ; clé API, assistant de clé et fournisseur cloud (Bedrock, Vertex…) paient au token.
  const SUBSCRIPTION = ['claude.ai', 'oauth_token', 'unknown'];
  function setMode(mode, auth, onCheck) {
    curMode = mode;
    authMethod = auth?.method || 'none';
    const chip = $('#mode-chip', root);
    const check = '<button class="btn ghost small-btn" id="btn-auth" title="Relire la connexion de claude (claude auth status)" aria-label="Vérifier la connexion">Vérifier<span class="hide-tight"> la connexion</span></button>';
    if (mode === 'real') {
      const how = SUBSCRIPTION.includes(authMethod) ? 'ton abonnement' : authMethod === 'third_party' ? 'fournisseur cloud' : 'clé API';
      chip.innerHTML = `<span class="mode real" title="Les membres sont de vraies sessions Claude Code (${how})">Vraies sessions</span>${check}`;
    } else {
      // Une vérification qui n'a pas pu se faire ne veut pas dire « pas connecté ».
      const why = auth?.error ? 'La connexion de claude n’a pas pu être vérifiée (délai dépassé ou lancement impossible) : clique sur « Vérifier la connexion » pour réessayer'
        : auth?.installed ? 'claude n’est connecté à aucun compte' : 'claude est introuvable sur cette machine';
      chip.innerHTML = `<span class="mode sim" title="${esc(why)}. En attendant, les membres sont simulés">Mode simulé</span>${check}`;
    }
    $('#btn-auth', root).addEventListener('click', (e) => { e.currentTarget.blur(); onCheck(); });
    drawCost();
  }

  // Coût du jour. Sur un abonnement claude.ai, rien n'est facturé en plus : le montant n'est qu'un équivalent API.
  let cost = 0;
  function setCost(v) { cost = Number(v) || 0; drawCost(); }
  function drawCost() {
    const subscription = billings.length ? !billings.includes('api') : curMode === 'real' && SUBSCRIPTION.includes(authMethod);
    const n = cost.toFixed(2).replace('.', ',');
    $('#cost', root).textContent = subscription ? `≈ ${n} $` : `${n} $`;
    $('#cost-box', root).title = subscription
      ? 'Estimation : ce que coûterait ce travail avec une clé API. Ton abonnement claude.ai couvre ces sessions, ce montant n’est pas facturé en plus.'
      : 'Estimation calculée par Claude Code, pas une facture';
  }

  // Limites d'utilisation de l'abonnement : elles remplacent le coût dès que le cœur sait les lire.
  // Sinon (clé API, fournisseur cloud, inconnu), le coût reste affiché comme avant.
  let limits = null, usageBusy = false, lastUsage = '';
  function setLimits(l) { limits = normLimits(l); drawUsage(); }
  function drawUsage() {
    const box = $('#usage', root);
    $('#cost-box', root).classList.toggle('hidden', !!limits);
    if (!limits) { box.className = 'usage hidden'; return; }
    const now = Date.now();
    const wins = limits.windows.map((w) => windowView(w, now));
    const block = limits.block && limits.block.until > now ? limits.block : null;
    const overage = limits.overage;
    const hint = usageBusy ? 'Actualisation en cours…' : 'Clique pour actualiser';
    let html;
    if (block) {
      html = `<span class="usage-block"><strong>Limite atteinte</strong><span>reprise ${esc(when(block.until, now, 'vers', true))}</span></span>`;
    } else if (!wins.length) {
      html = '<span class="usage-row none"><span class="usage-lbl">Limites</span><b class="usage-pct">—</b><span class="usage-bar"><i style="width:0%"></i></span></span>';
    } else {
      // Deux lignes au plus, pour tenir dans la place de l'ancien coût : la barre du haut ne doit pas déborder.
      html = shownWindows(wins, overage.inUse ? 1 : 2).map((w) => `<span class="usage-row ${w.level}"><span class="usage-lbl">${esc(w.short)}</span>`
        + `<b class="usage-pct">${w.pct == null ? '—' : pctText(w.pct)}</b>`
        + `<span class="usage-bar"><i style="width:${w.pct == null ? 0 : Math.min(100, w.pct)}%"></i></span></span>`).join('');
    }
    if (overage.inUse && !block) html += '<span class="usage-extra">Usage payant</span>';
    const lines = [
      block && `${block.reason || 'Limite atteinte'}. Reprise ${when(block.until, now, 'vers')}.`,
      ...(wins.length ? wins.map((w) => windowLine(w, now)) : ['Pas encore de relevé des limites.']),
      overage.label,
      limits.updatedAt && `Relevé ${when(limits.updatedAt, now)}`,
      hint,
    ].filter(Boolean);
    const summary = block
      ? `Limite d’utilisation atteinte, reprise ${when(block.until, now, 'vers')}.${block.reason ? ` ${block.reason}.` : ''}`
      : `Limites d’utilisation : ${wins.length ? wins.map((w) => `${w.label} ${windowWord(w)}`).join(', ') : 'pas encore de relevé'}.`;
    box.className = ['usage', block && 'blocked', overage.inUse && 'overage', usageBusy && 'busy'].filter(Boolean).join(' ');
    box.title = lines.join('\n');
    box.setAttribute('aria-label', `${summary}${overage.inUse ? ' Usage payant en cours.' : ''} ${usageBusy ? hint : `${hint}.`}`);
    box.setAttribute('aria-busy', String(usageBusy));
    if (html !== lastUsage) { lastUsage = html; box.innerHTML = html; }
  }
  // Actualisation à la demande : le cœur peut lancer claude quelques secondes, une seule à la fois.
  function refreshLimits() {
    if (usageBusy || !onRefreshUsage) return;
    usageBusy = true;
    drawUsage();
    Promise.resolve().then(() => onRefreshUsage()).catch(() => {}).finally(() => { usageBusy = false; drawUsage(); });
  }
  const usageBox = $('#usage', root);
  usageBox.addEventListener('click', (e) => { e.currentTarget.blur(); refreshLimits(); });
  usageBox.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    e.stopPropagation();
    if (!e.repeat) refreshLimits();
  });
  // « reprise vers », « demain » et les remises à zéro passées restent justes sans rien demander au cœur.
  setInterval(drawUsage, 60000);

  const projectName = (id) => projects.find((p) => p.id === id)?.name || 'Projet débranché';
  const projectColor = (id) => { const c = projects.find((p) => p.id === id)?.color; return /^#[0-9a-f]{3,8}$/i.test(String(c || '')) ? c : '#9AA0A8'; };
  const taskName = (id) => tasks.find((x) => x.id === id)?.name || 'Tâche close';
  // Le référent n'a pas de worktree : il supervise toute la tâche.
  const where = (a) => (a.kind === 'enqueteur' ? `${SVC.commissariat.name} › ticket ${a.ticket || ''}` : a.kind === 'relecteur' ? `${taskName(a.task)} › relit la tâche` : `${taskName(a.task)} › ${a.worktreeId ? projectName(a.project) : 'toute la tâche'}`);
  // Son rôle, en un mot, à côté de son nom (cartes, fiche).
  const kindLabel = (a) => (a.kind === 'relecteur' ? 'inspecteur' : a.kind === 'enqueteur' ? 'enquêteur' : a.worktreeId ? projectName(a.project) : 'référent');
  // Membres connus de l'interface (mis à jour à chaque rendu) : collègues d'un même worktree.
  let allAgents = [];
  const matesOf = (a) => (a.worktreeId ? allAgents.filter((x) => x.worktreeId === a.worktreeId && x.id !== a.id) : []);

  // Évite qu'un double-clic réponde aussi à la demande suivante, qui vient se placer sous le curseur.
  let lastDecision = 0;
  function decideOnce(id, act, requestId) {
    const now = performance.now();
    if (now - lastDecision < 400) return;
    lastDecision = now;
    onDecision(id, act, requestId);
  }

  // Les listes ne sont reconstruites que si leur contenu change : les boutons restent stables pendant que les membres travaillent.
  let lastInbox = '';
  // Les membres changent sans cesse d'état : le panneau de tâche et le tableau ouverts suivent (sans relire git).
  function render(agents, selectedId) {
    renderLists(agents, selectedId);
    const m = $('#modal', root);
    if (isModalOpen() && m.dataset.kind === 'task') m.redraw?.();
    if (isModalOpen() && m.dataset.kind === 'tableau') panel?.update?.();
  }

  // ---------- « À toi » et « À lire » ----------
  // Ce que les membres ont à te dire (inbox.js) : une décision qui t'attend, un blocage ou une question (À toi), une fin
  // de tour (À lire). Le « lu » est tenu par le cœur : ouvrir sa fiche, « Lu », « Tout lu » ou ouvrir sa tâche. Une fois
  // lu, le membre quitte la boîte ; il reste visible dans la scène et dans le tableau.
  let lastSelected = null;
  // Lu tout de suite à l'écran, sans attendre le cœur (qui confirme en renvoyant le membre).
  function markRead(list) {
    const ids = list.filter((a) => a && unread(a)).map((a) => { a.seenNews = a.news; return a.id; });
    if (!ids.length) return;
    onMarkRead?.(ids);
    renderLists(allAgents, lastSelected);
  }
  const markSeen = (a) => markRead([a]);
  const markTaskSeen = (tid) => markRead(allAgents.filter((a) => (a.task || '') === (tid || '')));

  function renderLists(agents, selectedId) {
    allAgents = agents;
    const bills = [...new Set(agents.map((a) => a.billing).filter(Boolean))].sort();
    if (bills.join() !== billings.join()) { billings = bills; drawCost(); }
    const sleeping = agents.filter((a) => a.sleeping).length;
    $('#team-size', root).textContent = `${tasks.length} tâche${tasks.length > 1 ? 's' : ''} · ${agents.length} membre${agents.length > 1 ? 's' : ''}${sleeping ? ` · ${sleeping} en veille` : ''}`;
    lastSelected = selectedId;
    const { mine, toRead, reminders } = inboxOf(agents, tasks);
    const working = agents.filter((a) => a.state === 'working').length;
    const empty = !tasks.length
      ? `<h2>À toi</h2><p class="empty">Bienvenue ! ${esc(upperFirst(zone.each))} ${esc(place.of)} est une tâche. Clique sur « + Tâche » : tu choisis les dépôts concernés (front, back…) et un worktree est créé dans chacun.</p>`
      : !agents.length ? '<h2>À toi</h2><p class="empty">Ton équipe est vide. Clique sur « + Recruter » pour faire venir un premier membre.</p>'
        : `<h2>À toi</h2><p class="empty">Rien de nouveau.${working ? ` ${working} au travail.` : ''}</p><button type="button" class="btn ghost small-btn ib-board" data-act="tableau">▦ Voir toutes les tâches</button>`;
    const reminderCard = (t) => `<div class="card reminder" data-task="${esc(t.id)}" style="--c:${/^#[0-9a-f]{3,8}$/i.test(String(t.color || '')) ? t.color : '#9AA0A8'}">
      <div class="card-head">⏰ <strong>${esc(t.name)}</strong><span class="muted">${esc(t.wait.event || 'rappel')}</span></div>
      <p>Attendait « ${esc(t.wait.reason)} » depuis ${esc(ago(t.wait.since).replace(/^il y a /, ''))}.</p>
      <div class="actions"><button class="btn" data-act="resume-task">Reprendre</button><button class="btn ghost" data-act="tableau">Tableau</button></div></div>`;
    const inboxHtml = !mine.length && !toRead.length && !reminders.length ? empty
      : (mine.length ? `<section class="ib"><h2>À toi <span class="badge">${mine.length}</span></h2>${mine.map((a) => card(a, a.id === selectedId)).join('')}</section>` : '')
        + (toRead.length || reminders.length ? `<section class="ib"><h2>À lire <span class="badge quiet">${toRead.length + reminders.length}</span>${toRead.length > 1 ? '<button type="button" class="ib-all" data-act="read-all" title="Tout ce qui est à lire est lu">Tout lu</button>' : ''}</h2>${reminders.map(reminderCard).join('')}${toRead.map((a) => card(a, a.id === selectedId)).join('')}</section>` : '');
    if (inboxHtml === lastInbox) return;
    lastInbox = inboxHtml;
    const box = $('#inbox-list', root);
    box.innerHTML = inboxHtml;
    box.querySelectorAll('[data-act=read-all]').forEach((b) => b.addEventListener('click', () => markRead(inboxOf(allAgents, tasks).toRead)));
    box.querySelectorAll('.ib-board').forEach((b) => b.addEventListener('click', () => onTableau?.()));
    box.querySelectorAll('.card.reminder').forEach((el) => el.addEventListener('click', (e) => {
      const act = e.target.closest('button')?.dataset.act;
      if (act === 'resume-task') onTaskWait?.(el.dataset.task, null);
      else onTableau?.();
    }));
    box.querySelectorAll('.card[data-id]').forEach((el) => {
      el.addEventListener('click', (e) => {
        const b = e.target.closest('button');
        const act = b?.dataset.act;
        const a = allAgents.find((x) => x.id === el.dataset.id);
        if (act === 'qa-pick') pickOption(el.dataset.id, el.dataset.req, +b.dataset.o);
        // Réponse rapide : la fiche s'ouvre avec la réponse prête à partir (Entrée pour l'envoyer).
        else if (act === 'qr') { onSelect(el.dataset.id, true); prefill(b.dataset.v); }
        // Lu sans ouvrir sa fiche : la carte quitte la boîte.
        else if (act === 'read') markSeen(a);
        else if (act) decideOnce(el.dataset.id, act, el.dataset.req); else onSelect(el.dataset.id, true);
      });
      el.addEventListener('keydown', (e) => {
        if (e.target === el && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); e.stopPropagation(); onSelect(el.dataset.id, true); }
      });
    });
  }

  function card(a, selected) {
    let text = '';
    const r = a.state === 'waiting' ? a.request : null;
    const qr = questionOf(a);
    if (qr) {
      const more = (a.requests?.length || 1) > 1 ? `<p class="muted small">+ ${a.requests.length - 1} autre${a.requests.length > 2 ? 's' : ''} demande${a.requests.length > 2 ? 's' : ''} en attente</p>` : '';
      text = `<p>${qr.questions.length > 1 ? `Te pose ${qr.questions.length} questions` : 'Te pose une question'} :</p><p class="card-q">${esc(qr.questions[0].question)}</p>${more}`;
    } else if (r) {
      const more = (a.requests?.length || 1) > 1 ? `<p class="muted small">+ ${a.requests.length - 1} autre${a.requests.length > 2 ? 's' : ''} demande${a.requests.length > 2 ? 's' : ''} en attente</p>` : '';
      text = `<p>${esc(askLine(r))}</p><code>${esc(r.detail)}</code>${r.outside || r.blockedPath ? '<p class="warn small">Hors de son worktree</p>' : ''}<p class="muted small">Pourquoi : ${esc(r.why)}</p>${more}`;
    } else {
      // Aperçu de son message : la question posée (son dernier paragraphe), ou le début de son compte rendu.
      const q = asksQuestion(a);
      let rep = a.state === 'done' ? String(a.report || '').trim() : '';
      // Sa première ligne est déjà le résumé affiché juste au-dessus.
      const nl = rep.indexOf('\n');
      if (!q && plainText(nl < 0 ? rep : rep.slice(0, nl), 500) === plainText(a.action, 500)) rep = nl < 0 ? '' : rep.slice(nl + 1).trim();
      const excerpt = rep ? plainText(q ? rep.split(/\n\s*\n/).pop() : rep, 220) : '';
      text = `<p>${a.state === 'error' ? 'Est bloqué' : q ? 'A une question' : 'A terminé'} : ${esc(a.action)}</p>`
        + (excerpt && excerpt !== plainText(a.action, 220) ? `<p class="card-excerpt">${esc(excerpt)}</p>` : '')
        + (q ? quickHtml(a) : '');
    }
    // Sa tâche (pastille et nom), puis son dépôt (ou son rôle). « Lu » : tout sauf une décision qui l'attend.
    const t = tasks.find((x) => x.id === a.task);
    const color = /^#[0-9a-f]{3,8}$/i.test(String(t?.color || '')) ? t.color : '#9AA0A8';
    const taskName = t?.name || (a.kind === 'enqueteur' ? SVC.commissariat.name : '');
    const readBtn = a.state === 'waiting' ? '' : '<button class="btn ghost card-read" data-act="read" title="Lu : la carte quitte la boîte (le membre reste dans sa tâche)">✓ Lu</button>';
    return `<div class="card ${a.state} ${selected ? 'selected' : ''}" data-id="${a.id}" data-req="${r ? esc(r.id) : ''}" tabindex="0" role="button" aria-label="${esc(a.name)} : ${esc(STATES[a.state].label)}. Ouvrir">
      <div class="card-head">${stateIcon(a.state, 18)}${a.referent ? '<span class="tag-lead" title="Référent de la tâche">★</span>' : ''}<strong>${esc(a.name)}</strong><span class="muted">${esc(kindLabel(a))}</span>${taskName ? `<span class="card-task" title="Sa tâche"><span class="ig-dot" style="--c:${color}"></span>${esc(taskName)}</span>` : ''}</div>
      ${text}<div class="actions">${decisionButtons(a)}${readBtn}</div></div>`;
  }

  // ---------- Fiche d'un membre : son avancement, la conversation avec lui, ta réponse ----------
  // Construite une fois par membre ; ensuite, seules les parties qui changent sont redessinées : les boutons restent
  // sous le curseur, et le brouillon, le défilement du fil et les groupes dépliés restent en place.
  const person = $('#person', root);
  // Agrandie par défaut sur un grand écran, jusqu'à ce que le chef choisisse (son choix est retenu).
  let personWide = window.innerWidth >= 1600;
  try { const v = localStorage.getItem('bureau.fiche'); if (v) personWide = v === 'large'; } catch { /* stockage indisponible */ }
  // Sections repliables de la fiche : mission et réglages (gardées d'un membre à l'autre), autres actions et jauge du
  // contexte (propres au membre affiché ; ctxOpen null : la jauge se déplie d'elle-même quand il fatigue).
  let missionOpen = false, settingsOpen = false, moreOpen = false, ctxOpen = null;
  let todosOpen = false;
  let shown = null; // membre affiché
  let parts = {}; // dernier HTML de chaque partie de la fiche
  const conv = { id: null, entries: [], loaded: false, failed: false, early: [], open: new Set() };
  const drafts = new Map(); // brouillon de réponse de chaque membre (gardé en changeant de fiche)
  // Lui écrire rechargerait sa longue conversation (cache expiré, fatigue.js) : ask, le membre dont l'avertissement est
  // affiché ; ok, celui pour qui le chef a choisi d'envoyer quand même ; fresh, en repartant à neuf avec ce message.
  let reload = { ask: null, ok: null, fresh: false };

  function setPart(name, html) {
    if (parts[name] === html) return;
    parts[name] = html;
    const box = $(`[data-part="${name}"]`, person);
    if (box) box.innerHTML = html;
  }

  // Zone de réponse : elle grandit avec le texte, jusqu'à 40 % de la hauteur de la fenêtre.
  function autosize(ta) {
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = `${Math.min(ta.scrollHeight + 2, Math.max(120, Math.round(window.innerHeight * 0.4)))}px`;
  }

  function saveDraft() {
    const ta = $('textarea[name=msg]', person);
    if (!ta || !person.dataset.id) return;
    if (ta.value) drafts.set(person.dataset.id, ta.value); else drafts.delete(person.dataset.id);
  }

  function showPerson(a) {
    // Sa fiche ouverte : ce qu'il avait à te dire est lu (« À traiter »).
    markSeen(a);
    if (!a) {
      saveDraft();
      const was = !person.classList.contains('hidden');
      person.classList.add('hidden');
      person.dataset.id = '';
      shown = null;
      conv.id = null;
      legendPeek = false;
      if (was) drawLegend();
      return;
    }
    if (person.classList.contains('hidden')) { person.classList.remove('hidden'); drawLegend(); }
    if (person.dataset.id !== a.id) buildPerson(a);
    shown = a;
    updatePerson(a);
  }

  function buildPerson(a) {
    saveDraft();
    parts = {};
    todosOpen = false;
    moreOpen = false;
    ctxOpen = null;
    reload = { ask: null, ok: null, fresh: false };
    Object.assign(conv, { id: a.id, entries: [], loaded: false, failed: false, early: [], open: new Set() });
    person.dataset.id = a.id;
    person.classList.remove('hidden');
    person.classList.toggle('wide', personWide);
    const wideLabel = personWide ? 'Réduire la fiche' : 'Agrandir la fiche';
    // De haut en bas : qui il est et où il travaille, son état, ce que tu peux faire, son avancement, puis ses réglages
    // et sa mission, repliés (la mission, qui peut être longue, en dernier : elle ne repousse rien).
    person.innerHTML = `
      <div class="p-side">
        <div class="person-head"><div class="avatar" style="background:${a.look.shirt}" aria-hidden="true">${esc(a.name[0])}</div>
          <div class="p-id"><div class="pname">${esc(a.name)}</div><div class="muted" data-part="sub"></div></div>
          <button type="button" class="icon-btn p-wide-btn" data-act="wide" aria-pressed="${personWide}" title="${wideLabel}" aria-label="${wideLabel}">${personWide ? '⇤' : '⇥'}</button>
          <button type="button" class="icon-btn" data-act="close" aria-label="Fermer la fiche">×</button></div>
        <div class="p-where" data-part="where"></div>
        <div class="p-status" data-part="status"></div>
        <div class="p-tools" data-part="tools"></div>
        <div data-part="plan"></div>
        <div data-part="context"></div>
        <details class="p-sec" data-sec="settings"${settingsOpen ? ' open' : ''}><summary><span class="p-sec-title">Réglages</span><span class="p-sec-sum" data-part="settings-sum"></span></summary><div data-part="settings"></div></details>
        <details class="p-sec p-mission" data-sec="mission"${missionOpen ? ' open' : ''}><summary><span class="p-sec-title">Sa mission</span><span class="p-sec-sum" data-part="mission-sum"></span></summary><div class="md p-mission-body" data-part="mission"></div></details>
      </div>
      <div class="p-main">
        <div class="p-thread-wrap">
          <div class="p-thread" role="log" aria-live="off" aria-label="Conversation avec ${esc(a.name)}" tabindex="0"><p class="cv-info">Chargement de la conversation…</p></div>
          <button type="button" class="btn small-btn p-jump hidden" data-act="jump">↓ Derniers messages</button>
        </div>
        <div data-part="dock"></div>
        <form class="talk">
          <ul class="att-list" hidden></ul>
          <div class="talk-row">
            <button type="button" class="btn ghost att-btn" data-pick title="${esc(ATTACH_HINT)}" aria-label="Joindre des fichiers ou des images">${CLIP}</button>
            <textarea name="msg" rows="2" aria-label="Ton message à ${esc(a.name)}"></textarea>
            <div class="talk-btns">
              <button type="button" class="btn danger p-stop" data-act="stop" hidden title="${esc(STOP_HINT)}">■ Arrêter</button>
              <button class="btn primary">Envoyer</button>
            </div>
          </div>
          <p class="talk-help">Entrée : envoyer · Maj+Entrée : aller à la ligne · Ctrl+V : coller une capture</p>
        </form>
      </div>`;
    const ta = $('textarea[name=msg]', person);
    ta.value = drafts.get(a.id) || '';
    autosize(ta);
    $('[data-sec=settings]', person).addEventListener('toggle', (e) => { settingsOpen = e.currentTarget.open; });
    $('[data-sec=mission]', person).addEventListener('toggle', (e) => { missionOpen = e.currentTarget.open; });
    // Pièces jointes : trombone, fichiers glissés sur la fiche, capture collée dans la zone de réponse.
    filesFor(a.id).mount({ list: $('.att-list', person), button: $('[data-pick]', person), drop: person, paste: ta });
    const thread = $('.p-thread', person);
    trackOpen(thread, conv.open);
    thread.addEventListener('scroll', jumpButton, { passive: true });
    const id = a.id;
    Promise.resolve().then(() => onLoadConversation(id)).then((list) => {
      if (conv.id !== id) return;
      Object.assign(conv, { entries: mergeEntries(Array.isArray(list) ? list : [], conv.early), loaded: true, early: [] });
      if (shown) updatePerson(shown);
    }).catch(() => {
      if (conv.id !== id) return;
      Object.assign(conv, { entries: mergeEntries([], conv.early), loaded: true, failed: true, early: [] });
      if (shown) updatePerson(shown);
    });
  }

  // État, durée du tour, nombre d'actions, activité en cours ; et l'alerte si le mode auto n'est pas appliqué.
  function statusPart(a) {
    // En veille : sa session est fermée (rien en mémoire), la prochaine consigne la rouvre.
    const zz = a.sleeping && a.sessionId ? '<p class="small muted p-sleep">💤 En veille : sa session est fermée, rien ne reste en mémoire. Ta prochaine consigne la rouvre là où elle s’était arrêtée.</p>' : '';
    return statusHtml(a, conv.loaded ? turnStats(conv.entries) : null) + zz + [a.modeWarning, a.chromeWarning].filter(Boolean).map((w) => `<p class="warn small">${esc(w)}</p>`).join('');
  }

  function updatePerson(a) {
    const role = ROLES[a.role];
    const mates = matesOf(a);
    setPart('sub', `${a.referent ? '<span class="tag-lead" aria-hidden="true">★</span> Référent · ' : ''}${role.label} · ${role.model}`);
    setPart('where', whereHtml(a, mates));
    setPart('status', statusPart(a));
    setPart('tools', toolsHtml(a, mates));
    setPart('plan', planHtml(a.todos, { open: todosOpen }));
    setPart('context', ctxPart(a));
    setPart('settings-sum', esc(`Autonomie : ${AUTONOMY_SHORT[a.autonomy] || a.autonomy} · Chrome : ${a.chrome ? 'oui' : 'non'}`));
    setPart('settings', settingsHtml(a));
    setPart('mission-sum', esc(plainText(a.mission, 200)));
    setPart('mission', markdown(a.mission || ''));
    setPart('dock', dockHtml(a));
    placeholder(a);
    // « Arrêter » : tant qu'il travaille ou attend ta réponse. Un arrêt en cours garde le bouton grisé.
    const stop = $('.p-stop', person);
    if (stop) {
      const busy = a.state === 'working' || a.state === 'waiting';
      stop.hidden = !busy;
      if (!busy) { stop.disabled = false; stop.textContent = '■ Arrêter'; }
    }
    drawThread();
  }

  // Le texte d'attente de la zone de réponse : à qui tu écris, ou ce que ton message rechargerait.
  function placeholder(a) {
    const ta = $('textarea[name=msg]', person);
    const ph = a.state === 'waiting' ? 'Répondre par une consigne (sa demande sera mise de côté)…'
      : asksQuestion(a) ? 'Répondre à sa question…' : a.halted ? `Dis à ${a.name} ce que tu veux à la place…`
        : reloadHint(a) || `Écrire à ${a.name} : une consigne, une précision, une retouche…`;
    if (ta && ta.placeholder !== ph) ta.placeholder = ph;
  }

  // Son dernier message du chef (mission, consigne, réponse), pour le corriger après un arrêt.
  function lastChefText() {
    // Le dernier message du chef lui-même (pas celui du référent ni les nouvelles du Bureau).
    const e = conv.entries.findLast((x) => x.kind === 'chef' && !['reprise', 'relance', 'bureau', 'referent'].includes(x.via) && !x.from && String(x.text || '').trim());
    return e ? String(e.text).trim() : '';
  }

  // Arrêter : le bouton reste grisé jusqu'à ce que le membre soit arrêté ; la zone de réponse prend le focus.
  function stopShown(a, b) {
    if (b.disabled) return;
    b.disabled = true;
    b.textContent = 'Arrêt…';
    $('textarea[name=msg]', person)?.focus();
    Promise.resolve(onPersonAction(a.id, 'stop')).then((ok) => {
      if (ok === false && b.isConnected) { b.disabled = false; b.textContent = '■ Arrêter'; }
    });
  }

  function drawThread() {
    const box = $('.p-thread', person);
    if (!box || !shown || !conv.loaded) return;
    if (conv.failed && !conv.entries.length) {
      box.innerHTML = '<p class="cv-info">L’historique de la conversation n’a pas pu être lu.</p>';
      box._blocks = null;
      return;
    }
    patchThread(box, threadBlocks(conv.entries, shown, { question: asksQuestion(shown), open: conv.open }), { force: !box._blocks });
    jumpButton();
  }

  // « Derniers messages » : visible quand le fil n'est pas en bas.
  function jumpButton() {
    const box = $('.p-thread', person);
    const btn = $('.p-jump', person);
    if (box && btn) btn.classList.toggle('hidden', box.scrollHeight - box.scrollTop - box.clientHeight < 120);
  }

  // Une entrée de la conversation (événement du cœur) : la fiche ouverte la montre aussitôt.
  function addLog(id, entry) {
    if (conv.id !== id || !entry) return;
    if (!conv.loaded) { conv.early.push(entry); return; }
    conv.entries = mergeEntries(conv.entries, [entry]);
    if (shown?.id === id) updatePerson(shown);
  }

  // Ce qui attend ta décision : l'avertissement avant de recharger sa conversation, puis demande de permission,
  // blocage, question, travail terminé.
  function dockHtml(a) {
    return (reload.ask === a.id ? reloadHtml(a, reloadOf(a)) : '') + decisionDock(a);
  }
  function decisionDock(a) {
    if (questionOf(a)) return questionForm(a);
    // Arrêté à ta demande : il attend ce que tu veux à la place (ton dernier message peut être repris et corrigé).
    if (a.halted) {
      const last = conv.loaded ? lastChefText() : '';
      return `<div class="dock halted row" role="region" aria-label="Arrêté"><p class="ask"><strong>Arrêté</strong> : dis-lui ce que tu veux à la place, ci-dessous.</p>
        ${last ? `<div class="person-actions"><button type="button" class="btn small-btn" data-act="edit-last" title="${esc(plainText(last, 200))}">✎ Reprendre mon dernier message</button></div>` : ''}</div>`;
    }
    const decisions = decisionButtons(a);
    if (!decisions) return '';
    const r = a.state === 'waiting' ? a.request : null;
    const q = asksQuestion(a);
    let head;
    if (r) {
      const more = (a.requests?.length || 1) > 1 ? ` <span class="muted small">(puis ${a.requests.length - 1} autre${a.requests.length > 2 ? 's' : ''})</span>` : '';
      head = `<p class="ask"><strong>${esc(askLine(r))}</strong>${more}</p>
        ${r.tool === 'Plan' ? `<div class="req-full md dock-plan">${markdown(r.full || r.detail)}</div>` : `<pre class="req-full">${esc(r.full || r.detail)}</pre>`}
        ${r.outside ? '<p class="warn small">Attention : hors de son worktree.</p>' : ''}
        ${r.blockedPath ? `<p class="warn small">Accès demandé hors du worktree : ${esc(r.blockedPath)}</p>` : ''}
        ${r.why ? `<p class="muted small">Pourquoi : ${esc(r.why)}</p>` : ''}
        ${r.reason ? `<p class="muted small">Raison de Claude Code : ${esc(r.reason)}</p>` : ''}
        ${r.noAlways ? '' : `<p class="muted small">« Toujours » : ${esc(r.alwaysLabel || ALWAYS_DEFAULT)}.</p>`}`;
    } else if (a.state === 'error') head = `<p class="ask"><strong>Bloqué</strong> : ${esc(a.action)}</p>`;
    else if (q) head = `<p class="ask"><strong>${esc(a.name)} te pose une question</strong> : lis son dernier message, puis réponds ci-dessous.</p>${quickHtml(a)}`;
    // Travail terminé : son compte rendu est dans la conversation, il ne reste que les boutons.
    else head = '<p class="ask"><strong>Travail terminé</strong></p>';
    return `<div class="dock ${a.state}${q ? ' question' : ''}${!r && !q && a.state === 'done' ? ' row' : ''}" role="region" aria-label="À traiter">${head}
      <div class="person-actions decisions" data-req="${r ? esc(r.id) : ''}">${decisions}</div></div>`;
  }

  // ---------- Répondre aux questions de Claude ----------
  // Choix en cours pour la question affichée (options cochées, réponse libre par question) : ils survivent aux
  // mises à jour de la fiche tant que la question est la même.
  const qa = { reqId: null, picks: new Map(), other: new Map() };
  function qaFor(r) {
    if (qa.reqId !== r.id) Object.assign(qa, { reqId: r.id, picks: new Map(), other: new Map() });
    return qa;
  }

  function questionForm(a) {
    const r = questionOf(a);
    qaFor(r);
    const qs = r.questions;
    const instant = simpleQuestion(r) && !qa.other.has(0);
    const more = (a.requests?.length || 1) > 1 ? ` <span class="muted small">(puis ${a.requests.length - 1} autre${a.requests.length > 2 ? 's' : ''} demande${a.requests.length > 2 ? 's' : ''})</span>` : '';
    const body = qs.map((q, i) => {
      const picks = qa.picks.get(i) || new Set();
      const other = qa.other.get(i);
      const mark = (on) => (q.multiSelect ? (on ? '☑' : '☐') : (on ? '◉' : '○'));
      return `<fieldset class="qa-q" data-q="${i}"><legend>${qs.length > 1 ? `<span class="qa-n">${i + 1}/${qs.length}</span>` : ''}${q.header ? `<span class="qa-head">${esc(q.header)}</span>` : ''}<span class="qa-text">${esc(q.question)}</span>${q.multiSelect ? '<span class="qa-multi">plusieurs choix possibles</span>' : ''}</legend>
        <div class="qa-opts">${q.options.map((o, j) => {
          const on = picks.has(o.label);
          return `<button type="button" class="qa-opt${on ? ' on' : ''}" data-act="qa-opt" data-q="${i}" data-o="${j}" aria-pressed="${on}"><span class="qa-mark" aria-hidden="true">${mark(on)}</span><span class="qa-lbl"><strong>${esc(o.label)}</strong>${o.description ? `<span class="qa-desc">${esc(o.description)}</span>` : ''}</span></button>`;
        }).join('')}
          <button type="button" class="qa-opt other${other != null ? ' on' : ''}" data-act="qa-other" data-q="${i}" aria-pressed="${other != null}"><span class="qa-mark" aria-hidden="true">✎</span><span class="qa-lbl"><strong>Autre réponse…</strong></span></button></div>
        ${other != null ? `<textarea class="qa-other-text" data-q="${i}" rows="2" aria-label="Ta réponse : ${esc(q.question)}" placeholder="Ta réponse (Entrée pour envoyer)">${esc(other)}</textarea>` : ''}</fieldset>`;
    }).join('');
    return `<div class="dock waiting question qa" role="region" aria-label="Sa question">
      <p class="ask"><strong>${esc(a.name)} te pose ${qs.length > 1 ? `${qs.length} questions` : 'une question'}</strong>${instant ? ' : un clic sur une réponse l’envoie.' : ''}${more}</p>
      ${r.why ? `<p class="muted small">${esc(r.why)}</p>` : ''}${body}
      <div class="person-actions decisions qa-actions" data-req="${esc(r.id)}">${instant ? '' : `<button type="button" class="btn primary" data-act="qa-send"${answersOf(a) ? '' : ' disabled'}>Envoyer ${qs.length > 1 ? 'mes réponses' : 'ma réponse'}</button>`}<button type="button" class="btn ghost" data-act="deny" title="${FREE_HINT}">Choisis toi-même</button></div></div>`;
  }

  // Réponses prêtes à partir (une par question), ou null s'il en manque une.
  function answersOf(a) {
    const r = questionOf(a);
    if (!r || qa.reqId !== r.id) return null;
    const out = {};
    for (const [i, q] of r.questions.entries()) {
      const parts = [...(qa.picks.get(i) || [])];
      const free = (qa.other.get(i) || '').trim();
      if (free) parts.push(free);
      if (!parts.length) return null;
      out[q.question] = parts.join(', ');
    }
    return out;
  }

  function refreshSend(a) {
    const b = $('[data-act=qa-send]', person);
    if (b) b.disabled = !answersOf(a);
  }

  function redrawQuestion(a, focus) {
    setPart('dock', dockHtml(a));
    $(focus, person)?.focus();
  }

  function toggleOption(a, i, j) {
    const r = questionOf(a);
    const q = r?.questions[i];
    const o = q?.options[j];
    if (!o) return;
    qaFor(r);
    // Question simple : le clic répond.
    if (simpleQuestion(r) && !qa.other.has(0)) { send(a, r, { [q.question]: o.label }); return; }
    const picks = qa.picks.get(i) || new Set();
    if (q.multiSelect) { if (picks.has(o.label)) picks.delete(o.label); else picks.add(o.label); } else { picks.clear(); picks.add(o.label); qa.other.delete(i); }
    qa.picks.set(i, picks);
    redrawQuestion(a, `[data-act=qa-opt][data-q="${i}"][data-o="${j}"]`);
  }

  function toggleOther(a, i) {
    const r = questionOf(a);
    if (!r) return;
    qaFor(r);
    if (qa.other.has(i)) qa.other.delete(i);
    else {
      qa.other.set(i, '');
      if (!r.questions[i].multiSelect) qa.picks.delete(i);
    }
    redrawQuestion(a, qa.other.has(i) ? `.qa-other-text[data-q="${i}"]` : `[data-act=qa-other][data-q="${i}"]`);
  }

  function sendAnswers(a) {
    const r = questionOf(a);
    const answers = answersOf(a);
    if (r && answers) send(a, r, answers);
  }

  // Un seul envoi à la fois (un double-clic ne répond pas deux fois) ; en cas d'échec, les choix restent.
  let answering = false;
  function send(a, r, answers) {
    if (answering) return;
    answering = true;
    Promise.resolve(onAnswer(a.id, r.id, answers)).then((ok) => {
      if (ok !== false && qa.reqId === r.id) Object.assign(qa, { reqId: null, picks: new Map(), other: new Map() });
    }).finally(() => { answering = false; });
  }

  // Depuis la carte « À traiter » : un clic sur une option d'une question simple y répond.
  function pickOption(id, reqId, j) {
    const a = allAgents.find((x) => x.id === id);
    const r = questionOf(a);
    const q = r?.id === reqId ? r.questions[0] : null;
    if (!q?.options[j] || !simpleQuestion(r)) { onSelect(id, true); return; }
    send(a, r, { [q.question]: q.options[j].label });
  }

  // Question posée en texte : réponses rapides (ses choix, ou Oui / Non). Un clic prépare la réponse.
  function quickHtml(a) {
    const replies = quickReplies(a.report);
    return replies.length ? `<div class="qr" role="group" aria-label="Réponses rapides">${replies.map((x) => `<button type="button" class="qr-chip" data-act="qr" data-v="${esc(x.text)}" title="Préparer cette réponse (Entrée pour l’envoyer)">${esc(x.label)}</button>`).join('')}</div>` : '';
  }

  // Met une réponse dans la zone de réponse de la fiche (à la suite d'un brouillon) et lui donne le focus.
  function prefill(text) {
    const ta = $('textarea[name=msg]', person);
    if (!ta || !text) return;
    ta.value = ta.value.trim() ? `${ta.value.replace(/\s+$/, '')}\n${text}` : text;
    autosize(ta);
    ta.focus();
    ta.setSelectionRange(ta.value.length, ta.value.length);
  }

  // Où il travaille : la tâche (un clic ouvre son panneau), son dépôt et sa branche ; puis avec qui.
  function whereHtml(a, mates) {
    if (a.kind === 'enqueteur') return `<div class="p-path"><button type="button" class="p-link" data-act="support" title="Ouvrir la console des tickets">${esc(SVC.commissariat.name)}</button><span class="p-sep" aria-hidden="true">›</span><span>Ticket ${esc(a.ticket || '')}</span></div><p class="p-team">Enquêteur : lit le code en lecture seule, ne voit que le ticket masqué</p>`;
    if (a.kind === 'relecteur') return `<div class="p-path"><button type="button" class="p-link" data-act="task" title="Ouvrir le panneau de la tâche">${esc(taskName(a.task))}</button><span class="p-sep" aria-hidden="true">›</span><span class="p-repo">relit toute la tâche</span></div><p class="p-team">Inspecteur ${esc(SVC.controle.of)} : relit tous les dépôts de la tâche sans rien modifier, puis repart</p>`;
    const task = `<button type="button" class="p-link" data-act="task" title="Ouvrir le panneau de la tâche">${esc(taskName(a.task))}</button>`;
    const repo = a.worktreeId
      ? `<span class="p-repo"><span class="proj-dot" style="--p:${projectColor(a.project)}"></span>${esc(projectName(a.project))}<code>${esc(a.branch)}</code></span>`
      : leadRepos(a);
    const team = [];
    if (a.referent) {
      const n = allAgents.filter((x) => x.leadId === a.id).length;
      team.push(`<span title="${esc(REFERENT_HINT)}">Référent : coordonne ${n ? `${n} membre${n > 1 ? 's' : ''}` : 'les membres'} et lit les dépôts sans les modifier</span>`);
    }
    const lead = a.leadId && allAgents.find((x) => x.id === a.leadId);
    if (lead) team.push(`Mission confiée par ${esc(lead.name)}, référent`);
    if (mates.length) team.push(`Partage son worktree avec ${esc(mates.map((m) => m.name).join(', '))}`);
    return `<div class="p-path">${task}<span class="p-sep" aria-hidden="true">›</span>${repo}</div>${team.length ? `<p class="p-team">${team.join(' · ')}</p>` : ''}`;
  }

  function settingsHtml(a) {
    return `<dl class="p-set"><dt>Autonomie</dt><dd><select name="autonomy" class="p-aut" aria-label="Autonomie de ${esc(a.name)}">${Object.entries(AUTONOMY).map(([k, v]) => `<option value="${k}" ${k === a.autonomy ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select>
        ${!a.modeWarning && a.autonomy === 'auto' ? `<p class="muted small" title="${esc(AUTO_HINT)}">Push, PR et commandes git d’un worktree partagé te restent soumis.</p>` : ''}</dd>
      <dt>Chrome</dt><dd>${chromeToggle(a)}</dd></dl>`;
  }

  const ctxPart = (a) => contextHtml(a, { open: ctxOpen, armed: freshArmed === a.id });

  // Accès à Chrome : une option de démarrage de sa session, qui ne change pas en plein travail.
  function chromeToggle(a) {
    const busy = a.state === 'working' || a.state === 'waiting';
    const title = busy ? `Mets ${a.name} en pause, ou attends qu’il ait fini, pour changer son accès à Chrome.` : `${CHROME_HINT} Sa session redémarre à ta prochaine consigne (il garde sa conversation ; ce qu’il a laissé tourner en arrière-plan s’arrête).`;
    return `<label class="check p-chrome" title="${esc(title)}"><input type="checkbox" name="chrome" ${a.chrome ? 'checked' : ''} ${busy ? 'disabled' : ''}> Accès à ton navigateur</label>`;
  }

  // Les dépôts que supervise le référent (il n'en a pas à lui), et qui y travaille.
  function leadRepos(a) {
    const task = tasks.find((x) => x.id === a.task);
    const wts = task?.worktrees || [];
    if (!wts.length) return '<span class="muted">pas encore de dépôt</span>';
    return wts.map((w) => {
      const who = allAgents.filter((x) => x.worktreeId === w.id).map((x) => x.name);
      return `<span class="p-repo"${who.length ? ` title="${esc(`Y travaille : ${who.join(', ')}`)}"` : ''}><span class="proj-dot" style="--p:${projectColor(w.projectId)}"></span>${esc(projectName(w.projectId))}</span>`;
    }).join('');
  }

  // Ses actions : sur une ligne, ce qui sert maintenant (reprendre, livrer, son travail, sa PR) ; le reste derrière
  // « Plus ». La pause café et repartir à neuf sont dans la jauge du contexte.
  function toolsHtml(a, mates) {
    const btn = (act, label, { cls = '', title = '' } = {}) => `<button type="button" class="btn small-btn${cls}" data-act="${act}"${title ? ` title="${esc(title)}"` : ''}>${label}</button>`;
    const main = [], more = [];
    if (a.state === 'idle') main.push(btn('resume', 'Reprendre', { cls: ' ok' }));
    if (a.worktreeId) {
      if (a.state === 'idle' || a.state === 'done') {
        main.push(btn('deliver', mates.length ? 'Livrer le worktree' : 'Livrer', {
          cls: a.state === 'done' ? ' ok' : '',
          title: mates.length ? `Livre tout le worktree, avec le travail de ${mates.map((m) => m.name).join(', ')}` : 'Committer, pousser et ouvrir la pull request',
        }));
      }
      main.push(btn('review', 'Voir son travail'));
      if (a.pr?.url) main.push(btn('open-pr', `Voir la PR #${esc(a.pr.number || '')}`));
      more.push(btn('terminal', 'Terminal', { title: 'Ouvrir un terminal dans son worktree' }));
      const urls = urlsForWorktree(a.worktreeId);
      if (urls.length) more.push(btn('preview', 'Aperçu', { title: `Ouvrir le résultat : ${urls[0]}` }));
      more.push(btn('task', 'Voir la tâche'));
    } else if (a.kind === 'relecteur') {
      main.push(btn('relecture', 'Voir la relecture'), btn('review', 'Voir le code relu'));
      more.push(btn('task', 'Voir la tâche'));
    } else if (a.kind === 'enqueteur') main.push(btn('support', 'Voir le ticket'));
    else main.push(btn('task', 'Voir la tâche')); // le référent n'a ni worktree, ni travail à livrer
    more.push(btn('release', 'Libérer le poste', { cls: ' ghost danger', title: 'Arrêter sa session : il quitte son poste' }));
    return `<div class="p-bar">${main.join('')}
        <button type="button" class="btn small-btn ghost p-more-btn" data-act="more" aria-expanded="${moreOpen}" aria-controls="p-more">${moreOpen ? 'Moins ▴' : 'Plus ▾'}</button></div>
      <div class="p-more" id="p-more"${moreOpen ? '' : ' hidden'}>${more.join('')}</div>`;
  }

  function toggleWide() {
    personWide = !personWide;
    try { localStorage.setItem('bureau.fiche', personWide ? 'large' : 'etroite'); } catch { /* stockage indisponible */ }
    person.classList.toggle('wide', personWide);
    const b = $('[data-act=wide]', person);
    const label = personWide ? 'Réduire la fiche' : 'Agrandir la fiche';
    if (b) Object.assign(b, { title: label, textContent: personWide ? '⇤' : '⇥' });
    b?.setAttribute('aria-pressed', String(personWide));
    b?.setAttribute('aria-label', label);
    autosize($('textarea[name=msg]', person));
    const t = $('.p-thread', person);
    if (t) t.scrollTop = t.scrollHeight;
  }

  // Répondre à une question : la zone de réponse prend le focus, le fil montre son dernier message.
  function focusReply() {
    const t = $('.p-thread', person);
    if (t) t.scrollTop = t.scrollHeight;
    // Une question de Claude : sa première réponse proposée prend le focus ; sinon, la zone de réponse.
    ($('.qa .qa-opt', person) || $('textarea[name=msg]', person))?.focus();
  }

  // « Repartir à neuf » ferme sa conversation : un second clic confirme. Sans lui, le bouton se désarme seul.
  let freshArmed = null, freshTimer = null;
  function armFresh(a) {
    clearTimeout(freshTimer);
    if (freshArmed === a.id) { freshArmed = null; onPersonAction(a.id, 'fresh'); }
    else {
      freshArmed = a.id;
      freshTimer = setTimeout(() => { freshArmed = null; if (shown) setPart('context', ctxPart(shown)); }, 4000);
    }
    if (shown) setPart('context', ctxPart(shown));
    $('[data-act=fresh]', person)?.focus();
  }

  // Écouteurs posés une seule fois sur la fiche : ils servent au membre affiché, quelles que soient ses mises à jour.
  person.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-act]');
    if (!b || !shown) return;
    const a = shown;
    const act = b.dataset.act;
    if (act === 'close') onSelect(null);
    else if (act === 'wide') toggleWide();
    else if (act === 'todos') { todosOpen = !todosOpen; setPart('plan', planHtml(a.todos, { open: todosOpen })); $('[data-act=todos]', person)?.focus(); }
    else if (act === 'more') { moreOpen = !moreOpen; setPart('tools', toolsHtml(a, matesOf(a))); $('[data-act=more]', person)?.focus(); }
    else if (act === 'ctx') { ctxOpen = b.getAttribute('aria-expanded') !== 'true'; setPart('context', ctxPart(a)); $('[data-act=ctx]', person)?.focus(); }
    else if (act === 'jump') { const t = $('.p-thread', person); if (t) t.scrollTop = t.scrollHeight; jumpButton(); }
    else if (act === 'answer') focusReply();
    else if (act === 'qa-opt') toggleOption(a, +b.dataset.q, +b.dataset.o);
    else if (act === 'qa-other') toggleOther(a, +b.dataset.q);
    else if (act === 'qa-send') sendAnswers(a);
    else if (act === 'qr') prefill(b.dataset.v);
    else if (act === 'stop') stopShown(a, b);
    else if (act === 'edit-last') prefill(lastChefText());
    else if (act === 'fresh') armFresh(a);
    else if (act === 'reload-send' || act === 'reload-fresh') {
      reload = { ask: a.id, ok: a.id, fresh: act === 'reload-fresh' };
      $('form.talk', person)?.requestSubmit();
    } else if (act === 'reload-cancel') {
      reload = { ask: null, ok: null, fresh: false };
      setPart('dock', dockHtml(a));
      $('textarea[name=msg]', person)?.focus();
    } else if (b.closest('.decisions')) decideOnce(a.id, act, b.closest('.decisions').dataset.req);
    else onPersonAction(a.id, act);
  });
  person.addEventListener('change', (e) => {
    const box = e.target.closest?.('input[name=chrome]');
    if (box && shown) {
      const on = box.checked;
      // Comme l'autonomie : la case suit l'état confirmé par le cœur.
      box.checked = !!shown.chrome;
      onPersonAction(shown.id, 'chrome', on);
      return;
    }
    const sel = e.target.closest?.('select[name=autonomy]');
    if (!sel || !shown) return;
    const v = sel.value;
    // Le sélecteur revient à la valeur connue tant que le cœur n'a pas confirmé (en cas d'erreur, il y reste).
    sel.value = shown.autonomy;
    onPersonAction(shown.id, 'autonomy', v);
  });
  person.addEventListener('input', (e) => {
    if (e.target.matches?.('textarea[name=msg]')) autosize(e.target);
    // Réponse libre à une question : gardée (la question peut être redessinée), et le bouton d'envoi suit.
    // Le HTML mémorisé suit la saisie : une mise à jour du membre ne redessine pas la question sous les doigts.
    if (e.target.matches?.('.qa-other-text') && shown) { qa.other.set(+e.target.dataset.q, e.target.value); parts.dock = dockHtml(shown); refreshSend(shown); }
  });
  person.addEventListener('keydown', (e) => {
    // Entrée dans une réponse libre envoie les réponses (Maj+Entrée : à la ligne).
    if (e.target.matches?.('.qa-other-text') && e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      if (!e.repeat && shown && answersOf(shown)) sendAnswers(shown);
      return;
    }
    if (!e.target.matches?.('textarea[name=msg]')) return;
    // Échap quitte la zone de réponse sans fermer la fiche (le brouillon reste).
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); e.target.blur(); return; }
    if (e.key !== 'Enter' || e.shiftKey || e.altKey || e.isComposing) return;
    e.preventDefault();
    if (!e.repeat) e.target.form.requestSubmit();
  });
  person.addEventListener('submit', (e) => {
    const form = e.target.closest('form.talk');
    if (!form || !shown) return;
    e.preventDefault();
    const a = shown;
    const ta = $('textarea[name=msg]', form);
    const v = ta.value.trim();
    const att = filesFor(a.id);
    if (!v && !att.count()) return;
    // Sa longue conversation dort depuis plus d'une heure : au premier envoi, le chef choisit avant de la recharger.
    // Entrée une seconde fois, ou « Envoyer quand même », l'envoie tel quel.
    if (reload.ask !== a.id && reloadOf(a)) {
      reload = { ask: a.id, ok: null, fresh: false };
      setPart('dock', dockHtml(a));
      return;
    }
    const act = reload.ok === a.id && reload.fresh ? 'fresh-talk' : 'talk';
    if (reload.ask) { reload = { ask: null, ok: null, fresh: false }; setPart('dock', dockHtml(a)); }
    ta.value = '';
    autosize(ta);
    drafts.delete(a.id);
    const t = $('.p-thread', person);
    if (t) t.scrollTop = t.scrollHeight;
    const send = att.count() ? sendWith(att, (files) => onPersonAction(a.id, act, v, files)) : onPersonAction(a.id, act, v);
    Promise.resolve(send).catch((ex) => { toast(ex?.message || String(ex), 6000); return false; }).then((ok) => {
      if (ok !== false) return;
      // Envoi raté : le texte revient lui aussi, si rien n'a été retapé entre-temps.
      if (person.dataset.id === a.id) {
        const box = $('textarea[name=msg]', person);
        if (box && !box.value) { box.value = v; autosize(box); }
      } else if (!drafts.get(a.id)) drafts.set(a.id, v);
    });
  });
  // La durée du tour en cours avance d'elle-même, comme le temps qui reste à son cache (jauge, zone de réponse et
  // avertissement avant de recharger sa conversation).
  setInterval(() => {
    if (!shown) return;
    setPart('status', statusPart(shown));
    setPart('context', ctxPart(shown));
    placeholder(shown);
    if (reload.ask === shown.id) setPart('dock', dockHtml(shown));
  }, 30000);

  // Pièces jointes en cours de chaque fiche : elles survivent aux mises à jour de la fiche et au changement de membre.
  const personFiles = new Map();
  function filesFor(id) {
    if (!personFiles.has(id)) personFiles.set(id, createAttachments({ onError: (msg) => toast(msg, 6000) }));
    return personFiles.get(id);
  }

  // ms : durée d'affichage, plus longue pour les récapitulatifs à lire.
  function toast(msg, ms = 3200) {
    const t = document.createElement('div');
    t.className = 'toast';
    t.textContent = msg;
    $('#toasts', root).appendChild(t);
    setTimeout(() => t.classList.add('out'), ms);
    setTimeout(() => t.remove(), ms + 500);
  }

  // nameOnly : seulement son prénom (membre en pause dehors). a peut aussi être { name, hint } : un habitant d'une
  // salle ou ce qu'on y touche (son nom, et ce qu'un clic ouvre).
  function tooltip(a, x, y, extra = '', { nameOnly = false } = {}) {
    const el = $('#tooltip', root);
    if (!a) { el.classList.add('hidden'); return; }
    el.classList.remove('hidden');
    el.style.left = `${x + 14}px`;
    el.style.top = `${y + 14}px`;
    if (nameOnly) { el.innerHTML = `<strong>${esc(a.name)}</strong>`; return; }
    if (a.hint !== undefined) { el.innerHTML = `<strong>${esc(a.name)}</strong>${a.hint ? `<br><span class="muted">${esc(a.hint)}</span>` : ''}`; return; }
    el.innerHTML = `<strong>${esc(a.name)}</strong> · ${STATES[a.state].label}${extra}<br><span class="muted">${esc(where(a))}</span><br>${esc(a.action)}`;
  }

  // Nom de branche proposé à partir du nom de la tâche ; jamais une branche déjà prise par une autre tâche.
  function slugify(text) {
    const stop = new Set(['le', 'la', 'les', 'un', 'une', 'des', 'de', 'du', 'd', 'l', 'et', 'a', 'au', 'aux', 'en', 'pour', 'sur', 'avec', 'dans']);
    const words = text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').split(' ').filter((w) => w && !stop.has(w));
    const verbs = { corriger: 'fix', reparer: 'fix', documenter: 'docs', mettre: 'chore' };
    const prefix = verbs[words[0]] || 'feat';
    const body = words.slice(verbs[words[0]] ? 1 : 0).filter((w) => !['ajouter', 'creer', 'faire'].includes(w)).slice(0, 3).join('-');
    if (!body) return '';
    const taken = (b) => tasks.some((x) => x.worktrees.some((w) => String(w.branch).toLowerCase() === b.toLowerCase()));
    let slug = `${prefix}/${body}`;
    for (let i = 2; taken(slug); i++) slug = `${prefix}/${body}-${i}`;
    return slug;
  }

  let opener = null;
  // Recruter dans une tâche : le membre travaille dans l'un de ses worktrees, seul ou avec d'autres membres.
  // Un dépôt pas encore dans la tâche peut être choisi : son worktree est créé à l'arrivée du membre.
  // slot 'lead' : le bureau du référent (la case « Référent » est alors cochée).
  const leadOf = (tid) => allAgents.find((a) => a.task === tid && a.referent);
  function openRecruit(taskId, slot, worktreeId, mission = '') {
    if (!tasks.length) { toast(`Ouvre d’abord une tâche : clique sur « + Nouvelle tâche » ${place.in}.`); return; }
    const asLead = slot === 'lead' && taskId && !leadOf(taskId);
    const free = tasks.filter((x) => hasFreeDesk(x.id) || (asLead && x.id === taskId));
    if (!free.length) { toast('Tous les postes sont occupés. Libère un poste ou ouvre une nouvelle tâche.'); return; }
    // Venu du panneau de la tâche : il se ferme pour laisser place au recrutement.
    if (isModalOpen()) { if (isModalBusy()) return; closeRecruit(); }
    if (slot === 'lead') slot = undefined;
    const chosen = taskId && free.some((x) => x.id === taskId) ? taskId : free[0].id;
    const m = showModal('recruit', { task: chosen });
    m.innerHTML = `<form class="modal-card" novalidate role="dialog" aria-modal="true" aria-labelledby="recruit-title">
      <h2 id="recruit-title">Recruter un membre</h2>
      <p class="muted">Un membre est une session Claude qui travaille sur une tâche, dans le worktree d’un de ses dépôts. Plusieurs membres peuvent partager le même worktree.</p>
      ${curMode === 'real' ? '' : '<p class="warn small">Mode simulé : ce membre fera semblant de travailler, il ne modifiera rien. Clique sur « Vérifier la connexion » une fois claude connecté.</p>'}
      <label>Tâche<select name="task">${tasks.map((x) => {
        const full = !hasFreeDesk(x.id) && !(asLead && x.id === taskId);
        return `<option value="${x.id}" ${x.id === chosen ? 'selected' : ''} ${full ? 'disabled' : ''}>${esc(x.name)}${full ? ' (complète)' : ''}</option>`;
      }).join('')}</select></label>
      <label class="check"><input type="checkbox" name="referent" ${asLead ? 'checked' : ''}> <span class="tag-lead" aria-hidden="true">★</span> Référent de la tâche : il recrute et coordonne lui-même des membres</label>
      <p class="muted small lead-note" ${asLead ? '' : 'hidden'}>${esc(REFERENT_HINT)}</p>
      <label>Worktree<select name="where"></select></label>
      <p class="muted small rec-note" hidden></p>
      <label>Mission<textarea name="mission" rows="${mission ? 6 : 2}" placeholder="Ajouter la route POST /api/favoris">${esc(mission)}</textarea></label>
      <div class="att-row"><button type="button" class="btn ghost small-btn" data-pick title="${esc(ATTACH_HINT)}">${CLIP} Joindre des fichiers…</button><span class="muted small">ou glisse-les ici, ou colle une capture (Ctrl+V)</span></div>
      <ul class="att-list" hidden></ul>
      <label>Profil<select name="role">${Object.entries(ROLES).map(([k, r]) => `<option value="${k}" ${k === 'poly' ? 'selected' : ''}>${r.label} · ${r.model} — ${r.hint}</option>`).join('')}</select></label>
      <label>Autonomie<select name="autonomy">${Object.entries(AUTONOMY).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
      <p class="muted small aut-note" hidden>${esc(AUTO_HINT)}</p>
      <label class="check"><input type="checkbox" name="chrome"> Accès à ton navigateur Chrome</label>
      <p class="muted small chrome-note" hidden>${esc(CHROME_HINT)}</p>
      <p class="error" hidden></p>
      <div class="modal-actions"><button type="button" class="btn" data-act="cancel">Annuler</button><button type="submit" class="btn primary">Recruter</button></div>
    </form>`;
    const f = $('form', m);
    const err = $('.error', f);
    const note = $('.rec-note', f);
    let wantedSlot = slot;
    // Options : les worktrees de la tâche (avec qui y travaille), puis les dépôts branchés qui n'y sont pas encore.
    const fillWhere = (wanted) => {
      const task = tasks.find((x) => x.id === f.task.value);
      if (!task) return;
      const opts = task.worktrees.map((w) => {
        const n = allAgents.filter((a) => a.worktreeId === w.id).length;
        return `<option value="wt:${esc(w.id)}" ${w.id === wanted ? 'selected' : ''}>${esc(projectName(w.projectId))} · ${esc(w.branch)}${n ? ` — ${n} membre${n > 1 ? 's' : ''}` : ''}</option>`;
      });
      const others = projects.filter((p) => !task.worktrees.some((w) => w.projectId === p.id));
      if (others.length) opts.push(`<optgroup label="Ajouter un dépôt à la tâche (nouveau worktree sur ${esc(task.branch)})">${others.map((p) => `<option value="p:${esc(p.id)}" data-project="${esc(p.id)}">${esc(p.name)}</option>`).join('')}</optgroup>`);
      f.where.innerHTML = opts.join('') || '<option value="" disabled selected>Aucun dépôt : branche d’abord un projet</option>';
      syncNote();
    };
    // Un seul référent par tâche : la case se grise quand la tâche choisie en a déjà un.
    const syncLead = () => {
      const lead = leadOf(f.task.value);
      f.referent.disabled = !!lead;
      if (lead) f.referent.checked = false;
      f.referent.closest('label').title = lead ? `${lead.name} est déjà le référent de cette tâche.` : REFERENT_HINT;
      $('.lead-note', f).hidden = !f.referent.checked;
      // Le référent n'a pas de worktree : il supervise toute la tâche.
      f.where.closest('label').hidden = f.referent.checked;
      syncNote();
    };
    const syncNote = () => {
      const v = f.where.value || '';
      const mates = v.startsWith('wt:') ? allAgents.filter((a) => a.worktreeId === v.slice(3)) : [];
      note.hidden = f.referent.checked || (!mates.length && !v.startsWith('p:'));
      note.textContent = mates.length
        ? `${mates.map((a) => a.name).join(', ')} ${mates.length > 1 ? 'y travaillent' : 'y travaille'} déjà : vous partagerez les mêmes fichiers. Donne une mission distincte pour éviter de vous marcher dessus.`
        : v.startsWith('p:') ? 'Un worktree sera créé dans ce dépôt, sur la branche de la tâche.' : '';
    };
    fillWhere(worktreeId);
    syncLead();
    f.task.addEventListener('change', () => { err.hidden = true; wantedSlot = undefined; fillWhere(); syncLead(); });
    f.referent.addEventListener('change', () => { err.hidden = true; syncLead(); });
    f.where.addEventListener('change', () => { err.hidden = true; syncNote(); });
    f.mission.addEventListener('input', () => { err.hidden = true; });
    f.autonomy.addEventListener('change', () => { $('.aut-note', f).hidden = f.autonomy.value !== 'auto'; });
    f.chrome.addEventListener('change', () => { $('.chrome-note', f).hidden = !f.chrome.checked; });
    $('[data-act=cancel]', f).addEventListener('click', closeRecruit);
    const seq = m.dataset.seq;
    const att = createAttachments({ onError: (msg) => { err.textContent = msg; err.hidden = false; } });
    att.mount({ list: $('.att-list', f), button: $('[data-pick]', f), drop: f, paste: f.mission });
    let reading = false;
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (reading) return;
      const data = Object.fromEntries(new FormData(f));
      const fail = (msg, field) => { err.textContent = msg; err.hidden = false; f[field].focus(); };
      if (!data.mission.trim()) return fail('Décris la mission du nouveau membre.', 'mission');
      const referent = f.referent.checked && !f.referent.disabled;
      const where = referent ? '' : String(data.where || '');
      if (!referent && !where) return fail('Choisis le worktree où le membre va travailler.', 'where');
      if (!referent && !hasFreeDesk(data.task)) return fail('Aucun poste libre dans cette tâche. Libère un poste ou choisis une autre tâche.', 'task');
      // Les pièces jointes sont lues avant de fermer le formulaire : un fichier illisible y est signalé.
      let files = [];
      if (att.count()) {
        reading = true;
        const go = $('button[type=submit]', f);
        go.disabled = true;
        const taken = att.take();
        try { files = await att.collect(taken); } catch (ex) {
          reading = false;
          go.disabled = false;
          att.restore(taken);
          return fail(ex?.message || String(ex), 'mission');
        }
        att.done(taken);
        if (!isModalOpen() || m.dataset.seq !== seq) return;
      }
      closeRecruit();
      onRecruit({
        task: data.task, worktree: where.startsWith('wt:') ? where.slice(3) : null, project: where.startsWith('p:') ? where.slice(2) : null,
        mission: data.mission.trim(), role: data.role, autonomy: data.autonomy, chrome: f.chrome.checked, referent, slot: referent ? undefined : wantedSlot, files,
      });
    });
    setTimeout(() => f.mission.focus(), 30);
  }

  // Liste des dépôts à cocher (création d'une tâche) ; « Brancher un dépôt… » en ajoute un, déjà coché.
  function projectChecks(checked) {
    return projects.length
      ? projects.map((p) => `<label class="check"><input type="checkbox" name="project" value="${esc(p.id)}" ${checked.has(p.id) ? 'checked' : ''}><span class="proj-dot" style="--p:${projectColor(p.id)}"></span>${esc(p.name)} <span class="muted small">${esc(folderOf(p.path))}</span></label>`).join('')
      : '<p class="muted small">Aucun dépôt branché pour l’instant.</p>';
  }

  // Nouvelle tâche : un îlot, une branche commune et un worktree par dépôt coché. Le brief (contrat d'API,
  // décisions communes) est donné à chaque membre au démarrage de sa session. La modale reste ouverte en cas d'erreur.
  // localRepos (sous terre) : les dépôts du dossier du souterrain, à cocher même s'ils ne sont pas encore branchés (ils
  // le sont à l'ouverture de la tâche).
  function openNewTask({ onCreate, onPickProject, localRepos = null, prefill = null }) {
    if (isModalOpen()) { if (isModalBusy()) return false; closeRecruit(); }
    const m = showModal('new-task');
    const pre = prefill || {};
    const known = (pre.projectIds || []).filter((id) => projects.some((p) => p.id === id));
    const checked = new Set(known.length ? known : projects.length === 1 ? [projects[0].id] : []);
    m.innerHTML = `<form class="modal-card wide" novalidate role="dialog" aria-modal="true" aria-labelledby="nt-title">
      <h2 id="nt-title">${esc(pre.title || 'Nouvelle tâche')}</h2>
      ${pre.note ? `<p class="small">${esc(pre.note)}</p>` : ''}
      <p class="muted">Une tâche est ${esc(zone.a)} ${esc(place.of)}. Elle ouvre un worktree dans chaque dépôt concerné, tous sur la même branche, et réunit les membres qui y travaillent.</p>
      <label>Nom de la tâche<input name="name" placeholder="Favoris produits" autocomplete="off" maxlength="80" value="${esc(pre.name || '')}"></label>
      <fieldset class="nt-projects"><legend>Dépôts concernés</legend><div class="nt-list">${projectChecks(checked)}</div><div class="nt-local" hidden></div>
        <button type="button" class="btn ghost small-btn" data-act="pick">+ Brancher un dépôt…</button></fieldset>
      <label>Branche (commune à tous les dépôts)<input name="branch" placeholder="feat/favoris-produits" autocomplete="off" value="${esc(pre.branch || '')}"></label>
      <label><span>Brief pour l’équipe <span class="muted small">(facultatif)</span></span><textarea name="brief" rows="5" placeholder="Contrat d’API, décisions communes… Par exemple :&#10;POST /api/favoris { produitId } → 201 { id, produitId, ajouteLe }&#10;GET /api/favoris → 200 [{ id, produitId, ajouteLe }]">${esc(pre.brief || '')}</textarea></label>
      <p class="muted small">Le brief est donné à chaque membre au démarrage de sa session. Chacun peut aussi lire, sans les modifier, les worktrees des autres dépôts de la tâche.</p>
      <p class="error" role="alert" tabindex="-1" hidden></p>
      <div class="modal-actions"><button type="button" class="btn" data-act="cancel">Annuler</button><button type="submit" class="btn primary">Ouvrir la tâche</button></div>
    </form>`;
    const f = $('form', m);
    const err = $('.error', f);
    const submit = $('button[type=submit]', f);
    let branchEdited = !!pre.branch;
    const fail = (msg, field) => { err.textContent = msg; err.hidden = false; (field ? f.elements.namedItem(field) : err)?.focus?.(); };
    const readChecks = () => { checked.clear(); f.querySelectorAll('input[name=project]:checked').forEach((x) => checked.add(x.value)); };
    // Les dépôts du dossier du souterrain pas encore branchés : cochés, ils sont branchés à l'ouverture de la tâche.
    const local = $('.nt-local', f);
    const drawLocal = (list) => {
      const free = listOf(list?.repos).filter((r) => !r.projectId && !r.elsewhere);
      local.hidden = !free.length;
      local.innerHTML = free.length ? `<p class="muted small">Dans ${esc(list.root)}, pas encore branchés :</p>${free.map((r) => `<label class="check"><input type="checkbox" name="local" value="${esc(r.path)}"><span class="proj-dot"></span>${esc(r.name)} <span class="muted small">à brancher</span></label>`).join('')}` : '';
    };
    if (localRepos) localRepos().then((list) => { if ($('#modal', root).contains(f)) drawLocal(list); }).catch(() => {});
    f.name.addEventListener('input', () => { err.hidden = true; if (!branchEdited) f.branch.value = slugify(f.name.value); });
    f.branch.addEventListener('input', () => { branchEdited = f.branch.value.trim() !== ''; err.hidden = true; });
    $('[data-act=cancel]', f).addEventListener('click', () => { if (!isModalBusy()) closeRecruit(); });
    $('[data-act=pick]', f).addEventListener('click', async (e) => {
      if (isModalBusy()) return;
      readChecks();
      const btn = e.currentTarget;
      btn.disabled = true;
      try {
        const p = await onPickProject();
        if (p?.id) checked.add(p.id);
      } catch (ex) { fail(ex?.message || String(ex)); } finally { btn.disabled = false; }
      if (!$('#modal', root).contains(f)) return;
      $('.nt-list', f).innerHTML = projectChecks(checked);
      if (localRepos) localRepos().then((list) => { if ($('#modal', root).contains(f)) drawLocal(list); }).catch(() => {});
    });
    f.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT' && e.target.type !== 'checkbox') e.preventDefault(); });
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (isModalBusy()) return;
      readChecks();
      const toPlug = [...f.querySelectorAll('input[name=local]:checked')].map((x) => x.value);
      const name = f.name.value.trim(), branch = f.branch.value.trim(), brief = f.brief.value.trim();
      if (!name) return fail('Donne un nom à la tâche.', 'name');
      if (!checked.size && !toPlug.length) return fail('Coche au moins un dépôt (ou branche-en un).', null);
      const problem = branchProblem(branch);
      if (problem) return fail(problem, 'branch');
      err.hidden = true;
      f.dataset.busy = '1';
      submit.disabled = true;
      submit.textContent = checked.size + toPlug.length > 1 ? 'Création des worktrees…' : 'Création du worktree…';
      try {
        for (const dir of toPlug) {
          const p = await onPickProject(dir);
          if (p?.id) checked.add(p.id);
        }
        await onCreate({ name, brief, branch, projectIds: [...checked], ...(pre.ticket ? { ticket: pre.ticket } : {}) });
        delete f.dataset.busy;
        if ($('#modal', root).contains(f)) closeRecruit();
      } catch (ex) {
        delete f.dataset.busy;
        submit.disabled = false;
        submit.textContent = 'Ouvrir la tâche';
        fail(ex?.message || String(ex), null);
        // Les dépôts déjà branchés en route restent cochés, parmi les projets.
        if (toPlug.length && $('#modal', root).contains(f)) {
          $('.nt-list', f).innerHTML = projectChecks(checked);
          localRepos?.().then((list) => { if ($('#modal', root).contains(f)) drawLocal(list); }).catch(() => {});
        }
      }
    });
    setTimeout(() => f.name.focus(), 30);
    return true;
  }

  // Projets branchés : une ligne par dépôt (tâches qui l'utilisent, membres), qui ouvre son panneau. localRepos (sous
  // terre) : les dépôts du dossier du souterrain pas encore branchés, chacun avec « Brancher ».
  function openProjects({ onOpen, onPickProject, localRepos = null }) {
    if (isModalOpen()) return false;
    const m = showModal('projects');
    let local = null;
    const refreshLocal = () => localRepos?.().then((list) => {
      local = list;
      if (isModalOpen() && $('#modal', root).dataset.kind === 'projects') draw();
    }).catch(() => {});
    const localHtml = () => {
      const free = listOf(local?.repos).filter((r) => !r.projectId && !r.elsewhere);
      if (!local) return '';
      if (local.missing) return `<p class="muted small">Le dossier ${esc(local.root)} est introuvable.</p>`;
      return free.length ? `<h3 class="prj-sub">Dans ${esc(local.root)}</h3><ul class="prj-list">${free.map((r) => `<li><span class="prj-main"><span class="proj-dot"></span><strong>${esc(r.name)}</strong> <code title="${esc(r.path)}">${esc(r.path)}</code><span class="muted small prj-st">Pas encore branché</span></span>
          <button type="button" class="btn small-btn" data-plug="${esc(r.path)}">Brancher</button></li>`).join('')}</ul>` : '';
    };
    const draw = () => {
      const rows = projects.map((p) => {
        const used = tasks.filter((x) => x.worktrees.some((w) => w.projectId === p.id));
        const n = allAgents.filter((a) => a.project === p.id).length;
        return `<li><span class="prj-main"><span class="proj-dot" style="--p:${projectColor(p.id)}"></span><strong>${esc(p.name)}</strong> <code title="${esc(p.path)}">${esc(p.path)}</code>
          <span class="muted small prj-st">${used.length ? `Tâche${used.length > 1 ? 's' : ''} : ${esc(used.map((x) => x.name).join(', '))}` : 'Aucune tâche'}${n ? ` · ${n} membre${n > 1 ? 's' : ''}` : ''}</span></span>
          <button type="button" class="btn small-btn" data-open="${esc(p.id)}">Gérer</button></li>`;
      }).join('');
      m.innerHTML = `<div class="modal-card wide prj" role="dialog" aria-modal="true" aria-labelledby="prjs-title">
        <div class="prj-head"><h2 id="prjs-title" tabindex="-1">Projets</h2><button type="button" class="icon-btn" data-act="close" aria-label="Fermer">×</button></div>
        <p class="muted">Les dépôts git branchés au bureau. Une tâche peut en utiliser plusieurs (un worktree dans chacun).</p>
        ${projects.length ? `<ul class="prj-list">${rows}</ul>` : '<p class="muted small">Aucun dépôt branché pour l’instant.</p>'}
        ${localHtml()}
        <p class="error" role="alert" hidden></p>
        <div class="modal-actions prj-actions"><button type="button" class="btn" data-act="pick">+ Brancher un projet</button><span class="grow"></span><button type="button" class="btn" data-act="close">Fermer</button></div>
      </div>`;
      const c = $('.modal-card', m);
      c.querySelectorAll('[data-act=close]').forEach((b) => b.addEventListener('click', closeRecruit));
      c.querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', () => { const pid = b.dataset.open; closeRecruit(); onOpen(pid); }));
      const plug = async (btn, dir) => {
        btn.disabled = true;
        try { await onPickProject(dir); } catch (ex) { const er = $('.error', c); er.textContent = ex?.message || String(ex); er.hidden = false; return; } finally { btn.disabled = false; }
        if (isModalOpen() && $('#modal', root).dataset.kind === 'projects') { draw(); $('#prjs-title', m)?.focus(); refreshLocal(); }
      };
      $('[data-act=pick]', c).addEventListener('click', (e) => plug(e.currentTarget));
      c.querySelectorAll('[data-plug]').forEach((b) => b.addEventListener('click', () => plug(b, b.dataset.plug)));
    };
    draw();
    refreshLocal();
    setTimeout(() => $('#prjs-title', m)?.focus(), 30);
    return true;
  }
  // Ouverture commune des modales. kind / project / task / agent / worktree disent ce qu'elle montre, pour la
  // fermer si le projet est débranché, la tâche close ou le membre parti pendant qu'elle est ouverte.
  let modalSeq = 0;
  function showModal(kind, { project = '', task = '', agent = '', worktree = '' } = {}) {
    opener = document.activeElement;
    const m = $('#modal', root);
    m.classList.remove('hidden');
    m.reload = null;
    Object.assign(m.dataset, { kind, project: project || '', task: task || '', agent: agent || '', worktree: worktree || '', seq: String(++modalSeq) });
    for (const el of [...root.children, document.getElementById('scene')]) if (el !== m) el.inert = true;
    // Un clic à côté ne la ferme pas : on y perdrait sa saisie (un texte sélectionné à la souris qui finit hors de
    // la carte compte aussi comme un clic à côté). Elle se ferme par ses boutons ou Échap.
    return m;
  }
  // Ferme la modale ouverte, quelle qu'elle soit (recrutement, livraison, libération, projet).
  function closeRecruit() {
    const m = $('#modal', root);
    m.classList.add('hidden');
    m.innerHTML = '';
    m.reload = null;
    Object.assign(m.dataset, { kind: '', project: '', task: '', agent: '', worktree: '', seq: '' });
    for (const el of [...root.children, document.getElementById('scene')]) el.inert = false;
    if (opener && opener.isConnected) opener.focus();
    opener = null;
  }
  const isModalOpen = () => !$('#modal', root).classList.contains('hidden');

  // Visionneuse du travail d'un poste (fichiers changés, diff, code du projet). target : { title, subtitle (HTML
  // déjà échappé), worktreeId } ; api : commits, changes, file, files ; onVsCode : ouvrir le poste dans VS Code.
  let viewer = null;
  function openViewer(target, api, onVsCode) {
    const m = showModal('viewer', { worktree: target.worktreeId || '', agent: target.agentId || '' });
    viewer = createViewer(m, { title: target.title, subtitle: target.subtitle, api, onVsCode, onClose: () => closeRecruit(), start: target.start || null, findings: target.findings || null });
    return true;
  }
  // Suivi des branches de tous les worktrees (api : voir branches.js).
  function openBranches(api) {
    const m = showModal('branches');
    createBranches(m, { ...api, close: () => closeRecruit() });
    return true;
  }

  // Panneaux en modale (archives, relecture, Bureau de contrôle, support) : build(m) construit le panneau et renvoie
  // son objet (reload…). Un événement du cœur relit le panneau ouvert s'il le concerne (panelChanged).
  let panel = null;
  function openPanel(kind, keys, build) {
    if (isModalOpen()) { if (isModalBusy()) return false; closeRecruit(); }
    const m = showModal(kind, keys);
    panel = build(m) || null;
    m.reload = () => panel?.reload?.();
    return true;
  }
  const openArchives = (api) => openPanel('archives', {}, (m) => createArchivesPanel(m, { ...api, close: () => closeRecruit() }));
  const openRelecture = (info, api) => openPanel('relecture', { task: info.taskId }, (m) => createRelecture(m, info, { ...api, close: () => closeRecruit() }));
  const openControle = (api) => openPanel('controle', {}, (m) => createControle(m, { ...api, close: () => closeRecruit() }));
  // Les skills du Bureau (opts : view 'import' d'emblée, forReview, service : le nom du service de la relecture).
  const openSkills = (api, opts = {}) => openPanel('skills', {}, (m) => createSkillsPanel(m, { ...api, close: () => closeRecruit() }, opts));
  const openSupport = (api) => openPanel('support', {}, (m) => createSupportPanel(m, { ...api, close: () => closeRecruit() }));
  // Le tableau des tâches (tableau.js) : il suit l'équipe tant qu'il est ouvert (render).
  const openTableau = (api) => openPanel('tableau', {}, (m) => createTableau(m, { ...api, close: () => closeRecruit() }));
  function panelChanged(kind, key = null) {
    const m = $('#modal', root);
    if (!isModalOpen() || m.dataset.kind !== kind) return;
    if (key && m.dataset.worktree !== key && m.dataset.task !== key) return;
    panel?.reload?.();
  }

  // Processus des projets (api : voir procpanel.js). Le panneau ouvert suit les processus lancés par le Bureau.
  let procPanel = null;
  function openProcesses(api) {
    const m = showModal('processes');
    procPanel = createProcessPanel(m, { ...api, close: () => closeRecruit() });
    return true;
  }
  function processesChanged(managed) {
    const m = $('#modal', root);
    if (isModalOpen() && m.dataset.kind === 'processes') procPanel?.update(managed);
  }
  // Nombre de processus en cours (barre du haut) et adresses par lieu (aperçu depuis la fiche d'un membre).
  let procUrls = new Map();
  function setProcessInfo(count, urls) {
    $('#procs-count', root).textContent = count || '';
    $('#more-count', root).textContent = count || '';
    $('#btn-more', root).title = `Projets, processus${count ? ` (${count} en cours)` : ''}, branches, archives, réglages`;
    procUrls = urls || new Map();
    if (shown) setPart('tools', toolsHtml(shown, matesOf(shown)));
  }
  const urlsForWorktree = (wtId) => procUrls.get(`w:${wtId}`) || [];

  // Le travail d'un worktree a bougé : sa visionneuse ouverte se relit.
  function workChanged(worktreeId) {
    const m = $('#modal', root);
    if (isModalOpen() && m.dataset.kind === 'viewer' && m.dataset.worktree === worktreeId) viewer?.refresh();
  }

  // Livraison : récapitulatif à valider, puis commit / push / PR. Rien ne part sans le clic sur « Livrer ».
  // Pendant l'envoi, l'écran ne peut pas être fermé : le résultat (ou l'erreur) s'y affiche toujours.
  // Même règle pour la libération d'un membre et les opérations du panneau d'un projet.
  const isModalBusy = () => !!$('#modal [data-busy]', root);
  const isModalFinished = () => !!$('#modal [data-finished]', root);
  const PR_STATES = { MERGED: 'fusionnée', CLOSED: 'fermée', OPEN: 'ouverte' };
  const megas = (b) => `${(b / 1048576).toFixed(1).replace('.', ',')} Mo`;
  // target : le worktree livré { worktreeId, task, title, members } ; tout le travail de ses membres part ensemble.
  // La relecture vue de la livraison : son verdict, si elle est encore à jour, et le rappel quand le projet demande de
  // relire avant chaque livraison. Elle ne bloque jamais la livraison : c'est le chef qui décide.
  function relectureLine(r) {
    if (!r) return '';
    const btn = (label) => `<button type="button" class="btn small-btn" data-act="relecture">${label}</button>`;
    if (r.running) return `<p class="dlv-rel">${stampHtml({ status: 'running' })} <span class="small">${esc(r.by || 'Un inspecteur')} relit la tâche.</span> ${btn('Voir')}</p>`;
    if (r.status === 'done' && r.verdict) {
      const stale = r.upToDate === false;
      // Une relecture de plusieurs dépôts : le verdict affiché est celui de ce dépôt (ses remarques).
      const gap = !stale && r.missing ? ` ${r.missing > 1 ? `${r.missing} fichiers n’ont pas été lus` : 'Un fichier n’a pas été lu'}.` : '';
      return `<p class="dlv-rel">${stampHtml({ status: 'done', verdict: r.verdict, counts: r.counts })} <span class="small${stale || gap ? ' warn' : ''}">${stale ? 'Relu avant les derniers changements.' : `Relu ${esc(ago(r.at))}${r.repos > 1 ? ', avec les autres dépôts de la tâche' : ''}.${gap}`}</span> ${btn(stale ? 'Relire à nouveau' : 'Voir les remarques')}</p>`;
    }
    return r.required ? `<p class="dlv-rel warn small">Ce dépôt demande une relecture avant chaque livraison, et ce travail n’a pas été relu. ${btn('🔍 Faire relire')}</p>`
      : `<p class="dlv-rel muted small">Pas encore relu. ${btn('🔍 Faire relire')}</p>`;
  }
  function openDelivery(target, firstInfo, { onDeliver, onOpenPr, onRefresh, onRelecture }) {
    if (isModalOpen()) return false;
    const m = showModal('delivery', { task: target.task, worktree: target.worktreeId });
    const who = listOf(target.members).map(String);
    const openedAt = performance.now();
    draw(firstInfo, {});
    return true;

    function draw(info, keep) {
      const files = info.files;
      const n = files.filter((f) => f.committable).length;
      const fileLi = (f, i) => `<li class="${f.committable ? '' : 'skip'}${i >= 40 ? ' more hidden' : ''}"><span class="dlv-st">${esc(f.status)}</span>`
        + `<span class="dlv-path"><code>${esc(f.orig ? `${f.orig} → ${f.path}` : f.path)}</code>${f.note ? `<span class="muted small">${esc(f.note)}</span>` : ''}</span>`
        + `${f.add == null ? '' : `<span class="muted">+${f.add} −${f.del}</span>`}${f.sensitive ? '<span class="dlv-flag">secret ?</span>' : ''}${f.size ? `<span class="dlv-flag">${megas(f.size)}</span>` : ''}</li>`;
      const secrets = files.filter((f) => f.sensitive).length;
      const large = files.filter((f) => f.size).length;
      const warns = [
        secrets === 1 && 'Un fichier ressemble à un secret (.env, clé…) : vérifie qu’il doit vraiment être commité.',
        secrets > 1 && `${secrets} fichiers ressemblent à des secrets (.env, clés…) : vérifie qu’ils doivent vraiment être commités.`,
        large && `${large > 1 ? `${large} fichiers dépassent` : 'Un fichier dépasse'} 5 Mo.`,
      ].filter(Boolean);
      const filesHtml = files.length
        ? `<ul class="dlv-files">${files.map(fileLi).join('')}</ul>${files.length > 40 ? `<button type="button" class="btn ghost small-btn" data-act="more">Afficher les ${files.length - 40} autres fichiers</button>` : ''}`
        : '<p class="muted">Aucune modification en attente de commit.</p>';
      const commitsHtml = info.commitsAhead == null
        ? `<p class="muted small">Branche de base <code>${esc(info.base)}</code> introuvable : impossible de lister les commits déjà faits.</p>`
        : info.commitsAhead ? `<p class="muted small">${info.commitsAhead} commit${info.commitsAhead > 1 ? 's' : ''} déjà sur la branche :</p><ul class="dlv-commits">${info.commits.map((c) => `<li><code>${esc(c)}</code></li>`).join('')}</ul>` : '';
      const pushOff = !info.hasRemote ? 'Ce dépôt n’a pas de remote « origin ».' : '';
      const prOff = !info.isGitHub ? 'Le remote n’est pas sur GitHub.' : !info.gh.installed ? 'GitHub CLI (gh) n’est pas installé.' : !info.gh.loggedIn ? 'gh n’est pas connecté (gh auth login).' : '';
      const prOn = !info.pr && !prOff && !!keep.pr;
      const prHtml = info.pr
        ? `<p class="small">Pull request ouverte : <button type="button" class="btn ghost small-btn" data-act="open-pr">#${info.pr.number}${info.pr.isDraft ? ' (brouillon)' : ''}</button> Le push la met à jour.</p>`
        : `${info.lastPr ? `<p class="muted small">Dernière PR de cette branche : #${info.lastPr.number} (${PR_STATES[info.lastPr.state] || esc(info.lastPr.state)}).</p>` : ''}
      <label class="check"><input type="checkbox" name="pr" ${prOff ? 'disabled' : ''} ${prOn ? 'checked' : ''}> Ouvrir une pull request sur GitHub${prOff ? ` <span class="muted">(${prOff})</span>` : ''}</label>
      <div class="dlv-pr ${prOn ? '' : 'hidden'}">
        <label>Titre de la PR<input name="title" value="${esc(keep.title ?? info.defaultTitle)}" autocomplete="off"></label>
        <label>Branche cible<input name="base" value="${esc(keep.base ?? info.base)}" autocomplete="off"></label>
        <label>Description<textarea name="body" rows="6">${esc(keep.body ?? info.defaultBody)}</textarea></label>
        <label class="check"><input type="checkbox" name="draft" ${keep.draft ?? true ? 'checked' : ''}> En brouillon (draft)</label>
      </div>`;
      m.innerHTML = `<form class="modal-card wide" novalidate role="dialog" aria-modal="true" aria-labelledby="dlv-title">
      <h2 id="dlv-title" tabindex="-1">Livrer ${esc(target.title)}</h2>
      <p class="muted">Branche <code>${esc(info.branch)}</code> vers <code>${esc(info.base)}</code>${info.remote ? ` · remote <code>${esc(info.remote)}</code>` : ''}</p>
      ${who.length > 1 ? `<p class="small">Tout le worktree est livré, avec le travail de ${esc(andList(who))}.</p>` : who.length ? `<p class="muted small">Travail de ${esc(who[0])}.</p>` : ''}
      ${info.blocker ? `<p class="error">${esc(info.blocker)}</p>` : ''}
      ${relectureLine(info.relecture)}
      <section><h3>Changements à committer${n ? ` (${n})` : ''}</h3>${filesHtml}${warns.map((w) => `<p class="warn small">${esc(w)}</p>`).join('')}${commitsHtml}</section>
      ${n ? `<label>Message de commit<textarea name="message" rows="5">${esc(keep.message ?? info.defaultMessage)}</textarea></label>` : ''}
      <label class="check"><input type="checkbox" name="push" ${pushOff ? 'disabled' : (keep.push ?? true) || prOn ? 'checked' : ''}> Pousser la branche sur origin <span class="muted" data-push-note>${pushOff ? `(${pushOff})` : ''}</span></label>
      ${prHtml}
      <p class="error dlv-error" role="alert" tabindex="-1" ${keep.error ? '' : 'hidden'}>${esc(keep.error || '')}</p>
      <div class="dlv-result" role="status" aria-live="polite" tabindex="-1" hidden></div>
      <div class="modal-actions"><button type="button" class="btn" data-act="cancel">Annuler</button><button type="submit" class="btn primary" ${info.blocker ? 'disabled' : ''}>${keep.error ? 'Réessayer' : 'Livrer'}</button></div>
    </form>`;
      const f = $('form', m);
      const field = (name) => f.elements.namedItem(name); // « title » est aussi une propriété du formulaire
      const err = $('.dlv-error', f);
      const result = $('.dlv-result', f);
      const submit = $('button[type=submit]', f);
      const cancel = $('[data-act=cancel]', f);
      const prBox = field('pr'), pushBox = field('push');
      // La PR a besoin du push : la case est cochée et verrouillée tant que la PR est demandée.
      const syncPush = () => {
        if (!pushBox || pushOff) return;
        const need = !!prBox?.checked;
        if (need) pushBox.checked = true;
        pushBox.disabled = need;
        $('[data-push-note]', f).textContent = need ? '(nécessaire pour la pull request)' : '';
      };
      syncPush();
      prBox?.addEventListener('change', () => { $('.dlv-pr', f).classList.toggle('hidden', !prBox.checked); syncPush(); });
      $('[data-act=more]', f)?.addEventListener('click', (e) => { f.querySelectorAll('.dlv-files .more').forEach((li) => li.classList.remove('hidden')); e.currentTarget.remove(); });
      cancel.addEventListener('click', () => { if (!isModalBusy()) closeRecruit(); });
      f.querySelectorAll('[data-act=open-pr]').forEach((b) => b.addEventListener('click', () => onOpenPr()));
      $('[data-act=relecture]', f)?.addEventListener('click', () => { if (!isModalBusy()) { closeRecruit(); onRelecture?.(); } });
      // Entrée dans un champ d'une ligne ne lance pas la livraison : il faut le bouton.
      f.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') e.preventDefault(); });
      const values = () => ({
        message: field('message')?.value, push: !!pushBox?.checked, pr: !!prBox?.checked,
        title: field('title')?.value, base: field('base')?.value, body: field('body')?.value, draft: field('draft')?.checked,
      });
      f.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (f.dataset.busy || performance.now() - openedAt < 400) return;
        if (f.dataset.finished) { closeRecruit(); return; }
        const v = values();
        const message = (v.message || '').trim();
        const pr = v.pr ? { title: (v.title || '').trim(), base: (v.base || '').trim(), body: v.body ?? '', draft: !!v.draft } : null;
        const push = v.push || !!pr;
        const fail = (msg) => { err.textContent = msg; err.hidden = false; err.focus(); };
        err.hidden = true;
        if (info.blocker) return fail(info.blocker);
        if (!n && !push && !pr) return fail('Rien à livrer : aucune modification à committer et aucune action cochée.');
        if (n && !message) return fail('Écris un message de commit.');
        if (pr && !pr.title) return fail('Donne un titre à la pull request.');
        if (pr && !pr.base) return fail('Indique la branche cible de la pull request.');
        f.dataset.busy = '1';
        submit.disabled = true;
        cancel.disabled = true;
        submit.textContent = 'Livraison…';
        result.innerHTML = '<p class="muted">Livraison en cours. Elle ne peut pas être interrompue : l’écran se débloque à la fin.</p>';
        result.hidden = false;
        try {
          const done = await onDeliver({ message, push, pr, expected: info.fingerprint });
          const lines = [
            done.committed && `Commit <code>${esc(done.committed)}</code> créé`,
            done.pushed && 'Branche poussée sur origin',
            done.pr?.url && `Pull request <button type="button" class="btn ghost small-btn" data-act="open-pr">#${done.pr.number || ''} ouvrir</button>`,
          ].filter(Boolean);
          result.innerHTML = `<p class="ok-line">Livraison terminée</p><ul>${(lines.length ? lines : ['Rien de nouveau à livrer']).map((l) => `<li>${l}</li>`).join('')}</ul>`;
          $('[data-act=open-pr]', result)?.addEventListener('click', () => onOpenPr());
          f.dataset.finished = '1';
          delete f.dataset.busy;
          submit.disabled = false;
          submit.textContent = 'Fermer';
          cancel.hidden = true;
          submit.focus();
        } catch (ex) {
          // L'état du poste a pu changer (commit fait, fichiers modifiés) : le récapitulatif est relu avant de réessayer.
          const fresh = await onRefresh().catch(() => null);
          delete f.dataset.busy;
          if (!$('#modal', root).contains(f)) return;
          draw(fresh || info, { ...v, error: ex.message || String(ex) });
          $('.dlv-error', m)?.focus();
        }
      });
      setTimeout(() => (keep.error ? null : (field('message') || $('#dlv-title', f)).focus()), 30);
    }
  }

  // Libérer un membre : sa session s'arrête. Son worktree appartient à la tâche et reste en place, sauf si le chef
  // le ferme (seulement s'il est le dernier à y travailler) : il quitte la tâche et son dossier est supprimé, avec sa
  // branche si demandé. S'il était le dernier membre de la tâche et que c'était son seul worktree, la tâche peut être
  // close dans la foulée. info : releaseInfo du cœur (état du worktree, collègues, tâche) ; ctx : { taskName, projectName }.
  // Pendant la fermeture de sa session, l'écran ne se ferme pas.
  function openRelease(a, firstInfo, ctx, { onRelease, onRefresh }) {
    if (isModalOpen()) return false;
    const m = showModal('release', { task: a.task, agent: a.id });
    const openedAt = performance.now();
    const WT = 'Fermer aussi son worktree : le retirer de la tâche et supprimer son dossier';
    draw(firstInfo, { removeWorktree: false });
    return true;

    function draw(info, keep) {
      const i = info && typeof info === 'object' ? info : { failed: true };
      const mates = listOf(i.mates).map(String);
      const taskName = i.taskName || ctx?.taskName || '';
      const where = `${esc(i.projectName || ctx?.projectName || 'dépôt')} · <code>${esc(i.branch || a.branch)}</code>`;
      const canClose = !i.failed && i.inTask !== false && !mates.length;
      const busy = a.state === 'working' || a.state === 'waiting';
      const offerTask = canClose && i.lastOfTask && i.onlyWorktree;
      let body;
      // Le référent n'a pas de worktree : seul son dossier de notes part avec lui, ses recrues restent à leur poste.
      if (i.noWorktree) {
        const recruits = listOf(i.recruits).map(String);
        body = `<p class="small">Il n’a pas de worktree : seul son dossier de notes est supprimé. Son bureau à part se libère pour un autre référent.</p>
          ${recruits.length ? `<p class="small">${esc(andList(recruits))} ${recruits.length > 1 ? 'restent' : 'reste'} à ${recruits.length > 1 ? 'leur poste' : 'son poste'} : tu ${recruits.length > 1 ? 'leur' : 'lui'} donneras toi-même les consignes.</p>` : ''}`;
      } else if (mates.length) body =`<p class="small">Son worktree (${where}) reste dans la tâche « ${esc(taskName)} », où ${mates.length > 1 ? 'travaillent' : 'travaille'} encore ${esc(andList(mates))} : il ne peut pas être fermé.</p>`;
      else if (!canClose) body = `<p class="warn small">L’état de son worktree (${where}) n’a pas pu être lu${i.error ? ` (${esc(i.error)})` : ''} : il reste en place.</p>`;
      else {
        body = `<p class="small">Son worktree : ${where} <span class="muted">· ${esc(deliveryStatus(i))}</span></p>
          ${cleanupHtml(i, { withWorktree: true, keep, path: i.worktreePath || a.worktreePath, branch: i.branch || a.branch, wtLabel: WT })}
          ${busy && worktreeRisks(i).length ? '<p class="muted small sub">Il travaille encore : si ses changements évoluent d’ici son départ, rien ne sera supprimé.</p>' : ''}
          ${offerTask ? `<label class="check rel-task"><input type="checkbox" name="closeTask" ${keep.closeTask ? 'checked' : ''}> Clore aussi la tâche « ${esc(taskName)} » : plus personne n’y travaille et elle n’a pas d’autre worktree</label>` : ''}
          <p class="muted small">Sans cette case, son worktree reste dans la tâche : tu le livres ou le retires depuis le panneau de la tâche.</p>`;
      }
      m.innerHTML = `<form class="modal-card" novalidate role="dialog" aria-modal="true" aria-labelledby="rel-title">
      <h2 id="rel-title" tabindex="-1">Libérer ${esc(i.name || a.name)} ?</h2>
      <p class="muted">Sa session Claude s’arrête et son poste se libère pour un autre membre.</p>
      ${body}
      ${i.delivering ? `<p class="error">Une livraison de son worktree est en cours : attends qu’elle se termine pour libérer ${esc(a.name)}.</p>` : ''}
      <p class="error rel-error" role="alert" tabindex="-1" ${keep.error ? '' : 'hidden'}>${esc(keep.error || '')}</p>
      <div class="dlv-result" role="status" aria-live="polite" tabindex="-1" hidden></div>
      <div class="modal-actions"><button type="button" class="btn" data-act="cancel">Annuler</button><button type="submit" class="btn primary" ${i.delivering ? 'disabled' : ''}>${keep.error ? 'Réessayer' : 'Libérer'}</button></div>
    </form>`;
      const f = $('form', m);
      const box = canClose ? $('.cleanup', f) : null;
      const closeBox = $('input[name=closeTask]', f);
      const err = $('.rel-error', f);
      const result = $('.dlv-result', f);
      const submit = $('button[type=submit]', f);
      const cancel = $('[data-act=cancel]', f);
      // La tâche ne se clôt qu'avec la fermeture du worktree ; le bouton passe en rouge dès que quelque chose sera supprimé.
      const sync = () => {
        const o = readCleanup(box);
        if (closeBox) { closeBox.disabled = !o.removeWorktree; if (!o.removeWorktree) closeBox.checked = false; }
        submit.classList.toggle('danger', o.removeWorktree);
        submit.textContent = f.dataset.finished ? 'Fermer' : keep.error ? 'Réessayer' : o.removeWorktree ? 'Libérer et fermer le worktree' : 'Libérer';
      };
      if (box) wireCleanup(box, sync);
      closeBox?.addEventListener('change', sync);
      sync();
      cancel.addEventListener('click', () => { if (!isModalBusy()) closeRecruit(); });
      // Entrée sur une case ne libère pas le membre : il faut le bouton.
      f.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') e.preventDefault(); });
      const finish = (html) => {
        result.innerHTML = html;
        result.hidden = false;
        f.dataset.finished = '1';
        f.querySelectorAll('input').forEach((x) => { x.disabled = true; });
        submit.disabled = false;
        submit.textContent = 'Fermer';
        submit.classList.remove('danger');
        cancel.hidden = true;
        submit.focus();
      };
      f.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (f.dataset.busy || performance.now() - openedAt < 400) return;
        if (f.dataset.finished) { closeRecruit(); return; }
        if (i.delivering) return;
        const o = box ? readCleanup(box) : { removeWorktree: false, force: false, deleteBranch: false, forceBranch: false };
        const problem = box ? cleanupProblem(i, o, true, WT) : null;
        if (problem) {
          err.textContent = problem.msg;
          err.hidden = false;
          (f.elements.namedItem(problem.field) || err).focus();
          return;
        }
        // « Supprimer quand même » vaut pour les changements affichés : s'ils changent d'ici là, rien n'est supprimé.
        const opts = { ...o, closeTask: !!closeBox?.checked, ...(o.force ? { expected: i.changesKey } : {}) };
        err.hidden = true;
        f.dataset.busy = '1';
        f.querySelectorAll('input, button').forEach((x) => { x.disabled = true; });
        submit.textContent = 'Libération…';
        result.innerHTML = `<p class="muted">${esc(a.name)} ferme sa session${o.removeWorktree ? ', puis son worktree est supprimé' : ''}. Ça peut prendre quelques secondes.</p>`;
        result.hidden = false;
        try {
          const res = await onRelease(opts);
          delete f.dataset.busy;
          const summary = releaseSummary(res, a.name, taskName);
          if (!res?.warning) {
            if ($('#modal', root).contains(f)) closeRecruit();
            toast(summary, 6000);
            return;
          }
          // Une partie de la fermeture n'a pas pu se faire : on le montre avant de fermer.
          if ($('#modal', root).contains(f)) finish(`<p class="ok-line">${esc(summary)}</p><p class="warn small">${esc(res.warning)}</p>`);
          else toast(`${summary} ${res.warning}`, 10000);
        } catch (ex) {
          const msg = ex?.message || String(ex);
          // L'état du worktree a pu changer (un collègue est arrivé, un fichier a été écrit) : il est relu.
          const fresh = await Promise.resolve().then(() => onRefresh?.()).catch(() => null);
          delete f.dataset.busy;
          if (!$('#modal', root).contains(f)) return;
          if (fresh?.gone) { finish(`<p class="ok-line">${esc(a.name)} a quitté son poste.</p><p class="warn small">${esc(msg)}</p>`); return; }
          draw(fresh || info, { ...o, closeTask: opts.closeTask, sig: box?.dataset.sig, error: msg });
          $('.rel-error', m)?.focus();
        }
      });
      setTimeout(() => { if (!keep.error && $('#modal', root).contains(f)) $('#rel-title', f).focus(); }, 30);
    }
  }

  // Panneau d'un projet : dépôt, tâches qui l'utilisent, worktrees conservés (à supprimer un par un), débranchement.
  // info : projectInfo enrichi par main.js (id, name, color). Chaque opération bloque le panneau jusqu'à sa fin.
  function openProject(firstInfo, { onRefresh, onRemoveWorktree, onRemoveProject, onOpenTask }) {
    if (isModalOpen() || !firstInfo || typeof firstInfo !== 'object') return false;
    const m = showModal('project', { project: firstInfo.id });
    const seq = m.dataset.seq;
    const alive = () => isModalOpen() && m.dataset.seq === seq;
    let info = firstInfo;
    // step : panneau ou confirmation du débranchement ; open : worktree dont les options sont dépliées.
    // drawnAt : dernier affichage ; les boutons destructeurs l'ignorent 400 ms (touche Entrée encore enfoncée).
    const ui = { step: 'main', open: null, keep: {}, itemError: '', error: '', notice: null, clean: false, drawnAt: 0 };
    const tooSoon = () => performance.now() - ui.drawnAt < 400;
    draw();
    return true;

    function card() { return $('.modal-card', m); }
    function setBusy(btn, label, note) {
      const c = card();
      c.dataset.busy = '1';
      c.querySelectorAll('input, button').forEach((x) => { x.disabled = true; });
      if (btn) btn.textContent = label;
      const st = $('.prj-status', c);
      if (st && note) { st.textContent = note; st.hidden = false; }
    }
    async function refresh() {
      const fresh = await Promise.resolve().then(() => onRefresh()).catch(() => null);
      if (fresh && typeof fresh === 'object') info = fresh;
    }
    // Une touche maintenue répète le clic sur le bouton qui a le focus : seule la première frappe compte.
    function noRepeat(c) { c.addEventListener('keydown', (e) => { if (e.repeat && (e.key === 'Enter' || e.key === ' ')) e.preventDefault(); }); }

    function memberLi(x) {
      const st = STATES[x.state];
      return `<li><span class="prj-main"><strong>${esc(x.name || 'Membre')}</strong>${x.taskId ? ` · ${esc(taskName(x.taskId))}` : ''}${x.branch ? ` · <code>${esc(x.branch)}</code>` : ''}</span>`
        + `${st ? `<span class="prj-state">${stateIcon(x.state, 14)} ${esc(st.label)}</span>` : x.state ? `<span class="prj-state muted">${esc(x.state)}</span>` : ''}</li>`;
    }
    function taskLi(x) {
      const who = listOf(x.members).filter((y) => typeof y === 'object');
      return `<li><span class="prj-main"><strong>${esc(x.name || 'Tâche')}</strong> · <code>${esc(x.branch || '')}</code>
        <span class="muted small prj-st">${who.length ? esc(who.map((y) => y.name).join(', ')) : 'Personne dans ce worktree'}</span></span>
        <button type="button" class="btn small-btn" data-task="${esc(x.id)}">Ouvrir la tâche</button></li>`;
    }
    function keptLi(k, idx) {
      const open = ui.open === k.path;
      const status = [worktreeStatus(k), branchStatus(k)].filter(Boolean).join(' · ');
      return `<li class="prj-wt${open ? ' open' : ''}" data-i="${idx}">
        <div class="prj-row"><span class="prj-main"><code title="${esc(k.path || '')}">${esc(folderOf(k.path) || 'worktree')}</code>${k.branch ? ` · <code>${esc(k.branch)}</code>` : ''}
          <span class="muted small prj-st">${esc(status)}</span></span>
          <button type="button" class="btn small-btn" data-act="wt-toggle" aria-expanded="${open}" ${open ? `aria-controls="prj-wt-${idx}"` : ''}>Supprimer</button></div>
        ${open ? `<div class="prj-wt-opts" id="prj-wt-${idx}">${cleanupHtml(k, { withWorktree: false, keep: ui.keep })}
          <p class="error prj-item-error" role="alert" tabindex="-1" ${ui.itemError ? '' : 'hidden'}>${esc(ui.itemError)}</p>
          <div class="modal-actions"><button type="button" class="btn" data-act="wt-cancel">Annuler</button><button type="button" class="btn primary danger" data-act="wt-remove" ${k.locked ? 'disabled' : ''}>Supprimer le worktree</button></div></div>` : ''}
      </li>`;
    }

    function draw(focus) {
      if (!alive()) return;
      ui.drawnAt = performance.now();
      const name = info.name || 'Projet';
      const members = listOf(info.members).filter((x) => typeof x === 'object');
      const usedBy = listOf(info.tasks).filter((x) => typeof x === 'object');
      const kept = listOf(info.kept).filter((x) => typeof x === 'object');
      if (ui.open && !kept.some((k) => k.path === ui.open)) { ui.open = null; ui.keep = {}; ui.itemError = ''; }
      const errorP = `<p class="error prj-error" role="alert" tabindex="-1" ${ui.error ? '' : 'hidden'}>${esc(ui.error)}</p>`;
      const status = '<p class="muted small prj-status" role="status" hidden></p>';
      if (ui.step === 'confirm') {
        const concerned = [
          usedBy.length && (usedBy.length > 1 ? 'les worktrees de ses tâches' : 'le worktree de sa tâche'),
          kept.length && (kept.length > 1 ? `les ${kept.length} worktrees conservés` : 'le worktree conservé'),
        ].filter(Boolean).join(' et ');
        m.innerHTML = `<div class="modal-card wide prj" role="dialog" aria-modal="true" aria-labelledby="prj-title">
        <h2 id="prj-title" tabindex="-1">Débrancher ${esc(name)} ?</h2>
        <p>Le projet quitte le bureau. Tu pourras le rebrancher plus tard.</p>
        ${usedBy.length ? `<p>${usedBy.length > 1 ? 'Ses worktrees quittent les tâches' : 'Son worktree quitte la tâche'} ${esc(andList(usedBy.map((x) => `« ${x.name} »`)))} (${usedBy.length > 1 ? 'elles restent' : 'elle reste'} ouverte${usedBy.length > 1 ? 's' : ''}).</p>` : ''}
        ${members.length ? `<p>${members.length > 1 ? `Ces ${members.length} membres seront libérés (leur session s’arrête)` : 'Ce membre sera libéré (sa session s’arrête)'} :</p>
        <ul class="prj-list">${members.map(memberLi).join('')}</ul>
        <p class="muted small">${members.length > 1 ? 'Leurs worktrees et leurs branches restent' : 'Son worktree et sa branche restent'} en place, sauf si tu coches la case ci-dessous.</p>`
    : '<p class="muted small">Personne n’y travaille en ce moment.</p>'}
        <label class="check"><input type="checkbox" name="clean" ${ui.clean ? 'checked' : ''}> Supprimer aussi les worktrees propres</label>
        <p class="muted small sub">${concerned ? `Concerne ${concerned}. ` : ''}Un worktree est toujours gardé s’il a des changements non commités, des commits sur aucune branche ou un état illisible.</p>
        <p><strong>Ton dépôt et ses branches ne sont pas touchés.</strong></p>
        ${errorP}${status}
        <div class="modal-actions"><button type="button" class="btn" data-act="back">Annuler</button><button type="button" class="btn primary danger" data-act="unplug-go">Débrancher</button></div>
      </div>`;
        const c = card();
        noRepeat(c);
        const clean = $('input[name=clean]', c);
        clean.addEventListener('change', () => { ui.clean = clean.checked; });
        $('[data-act=back]', c).addEventListener('click', () => { if (isModalBusy()) return; ui.step = 'main'; ui.error = ''; draw('unplug'); });
        // Le cœur refuse si les membres ne sont plus exactement ceux affichés ici.
        const shown = members.map((x) => x.id).filter((id) => id != null).map(String);
        $('[data-act=unplug-go]', c).addEventListener('click', (e) => unplug(e.currentTarget, shown));
        setTimeout(() => { if (alive()) (ui.error ? $('.prj-error', c) : $('#prj-title', c))?.focus(); }, 30);
        return;
      }
      const notice = ui.notice ? `<div class="dlv-result prj-notice" role="status" tabindex="-1"><p class="ok-line">${esc(ui.notice.text)}</p>${ui.notice.warning ? `<p class="warn small">${esc(ui.notice.warning)}</p>` : ''}</div>` : '';
      m.innerHTML = `<div class="modal-card wide prj" role="dialog" aria-modal="true" aria-labelledby="prj-title">
      <div class="prj-head"><span class="prj-dot" aria-hidden="true"></span><h2 id="prj-title" tabindex="-1">${esc(name)}</h2>
        <button type="button" class="icon-btn" data-act="close" aria-label="Fermer le panneau du projet">×</button></div>
      <dl class="prj-meta"><dt>Dépôt</dt><dd>${info.path ? `<code>${esc(info.path)}</code>` : '<span class="muted">inconnu</span>'}</dd>
        <dt>Branche de base</dt><dd>${info.base ? `<code>${esc(info.base)}</code>` : '<span class="muted">inconnue</span>'}</dd></dl>
      ${notice}
      <section><h3>Tâches${usedBy.length ? ` (${usedBy.length})` : ''}</h3>
        ${usedBy.length ? `<ul class="prj-list">${usedBy.map(taskLi).join('')}</ul>` : '<p class="muted small">Aucune tâche n’utilise ce dépôt en ce moment.</p>'}</section>
      <section><h3>Worktrees conservés${kept.length ? ` (${kept.length})` : ''}</h3>
        <p class="muted small">Laissés par des tâches closes ou retirés d’une tâche : leurs fichiers et leur branche y sont encore. Une nouvelle tâche sur la même branche les reprend.</p>
        ${kept.length ? `<ul class="prj-list">${kept.map(keptLi).join('')}</ul>` : '<p class="muted small">Aucun worktree conservé.</p>'}</section>
      ${errorP}${status}
      <div class="modal-actions prj-actions"><button type="button" class="btn danger" data-act="unplug">Débrancher le projet</button><span class="grow"></span><button type="button" class="btn" data-act="close">Fermer</button></div>
    </div>`;
      const c = card();
      noRepeat(c);
      if (info.color) $('.prj-dot', c).style.setProperty('--project', String(info.color));
      c.querySelectorAll('[data-act=close]').forEach((b) => b.addEventListener('click', () => { if (!isModalBusy()) closeRecruit(); }));
      c.querySelectorAll('[data-task]').forEach((b) => b.addEventListener('click', () => {
        if (isModalBusy()) return;
        const tid = b.dataset.task;
        closeRecruit();
        onOpenTask?.(tid);
      }));
      // La confirmation montre les membres relus à l'instant : un recrutement a pu se terminer depuis l'ouverture.
      $('[data-act=unplug]', c).addEventListener('click', async (e) => {
        if (isModalBusy()) return;
        Object.assign(ui, { error: '', notice: null });
        setBusy(e.currentTarget, 'Lecture…');
        await refresh();
        if (!alive()) return;
        delete card()?.dataset.busy;
        ui.step = 'confirm';
        draw();
      });
      c.querySelectorAll('.prj-wt').forEach((li) => {
        const k = kept[+li.dataset.i];
        $('[data-act=wt-toggle]', li).addEventListener('click', () => {
          if (isModalBusy()) return;
          const same = ui.open === k.path;
          Object.assign(ui, { open: same ? null : k.path, keep: {}, itemError: '', error: '' });
          draw(same ? `toggle:${li.dataset.i}` : 'opts');
        });
        const box = $('.cleanup', li);
        if (!box) return;
        wireCleanup(box);
        $('[data-act=wt-cancel]', li).addEventListener('click', () => {
          if (isModalBusy()) return;
          Object.assign(ui, { open: null, keep: {}, itemError: '' });
          draw(`toggle:${li.dataset.i}`);
        });
        $('[data-act=wt-remove]', li).addEventListener('click', (e) => removeKept(k, box, li, e.currentTarget));
      });
      setTimeout(() => {
        if (!alive()) return;
        // Options dépliées : le focus va sur « Annuler », jamais sur le bouton qui supprime.
        const target = focus === 'unplug' ? $('[data-act=unplug]', c)
          : focus === 'opts' ? $('.prj-wt.open [data-act=wt-cancel]', c)
            : focus?.startsWith?.('toggle:') ? $(`.prj-wt[data-i="${focus.slice(7)}"] [data-act=wt-toggle]`, c)
              : focus === 'item-error' ? $('.prj-item-error', c)
                : ui.error ? $('.prj-error', c) : ui.notice ? $('.prj-notice', c) : $('#prj-title', c);
        target?.focus();
      }, 30);
    }

    async function removeKept(k, box, li, btn) {
      if (isModalBusy() || tooSoon()) return;
      const o = readCleanup(box);
      const problem = cleanupProblem(k, o, false);
      const itemErr = $('.prj-item-error', li);
      if (problem) {
        itemErr.textContent = problem.msg;
        itemErr.hidden = false;
        (box.querySelector(`input[name="${problem.field}"]`) || itemErr).focus();
        return;
      }
      itemErr.hidden = true;
      setBusy(btn, 'Suppression…', `Suppression du worktree ${folderOf(k.path)}…`);
      let focus;
      try {
        const res = await onRemoveWorktree(k.path, { deleteBranch: o.deleteBranch, force: o.force, forceBranch: o.forceBranch });
        const text = worktreeSummary(res, k);
        Object.assign(ui, { open: null, keep: {}, itemError: '', error: '', notice: { text, warning: res?.warning ? String(res.warning) : '' } });
        toast(text, 4000);
        const before = info;
        await refresh();
        // Panneau pas relu : on retire au moins le worktree supprimé de la liste.
        if (info === before && res?.worktreeRemoved) info = { ...info, kept: listOf(info.kept).filter((x) => x.path !== k.path) };
      } catch (ex) {
        Object.assign(ui, { keep: { ...o, sig: box.dataset.sig }, itemError: ex?.message || String(ex), notice: null });
        focus = 'item-error';
        await refresh();
      }
      if (!alive()) return;
      delete card()?.dataset.busy;
      draw(focus);
    }

    // releaseMembers : identifiants des membres affichés à la confirmation. Si la liste a changé,
    // le cœur refuse : la confirmation est relue et réaffichée avec les membres actuels.
    async function unplug(btn, releaseMembers) {
      if (isModalBusy() || tooSoon()) return;
      const removeCleanWorktrees = !!$('input[name=clean]', card())?.checked;
      ui.clean = removeCleanWorktrees;
      setBusy(btn, 'Débranchement…', releaseMembers.length ? 'Les sessions des membres se ferment : ça peut prendre quelques secondes.' : 'Débranchement du projet…');
      try {
        const res = await onRemoveProject({ releaseMembers, removeCleanWorktrees });
        if (alive()) { delete card()?.dataset.busy; closeRecruit(); }
        toast(unplugSummary(res, info), 8000);
      } catch (ex) {
        ui.error = ex?.message || String(ex);
        await refresh();
        if (!alive()) return;
        delete card()?.dataset.busy;
        draw();
      }
    }
  }

  // Panneau d'une tâche : brief (modifiable), worktrees (état git, membres en direct, livraison, retrait), ajout
  // d'un dépôt, consigne à toute l'équipe, clôture. info : taskInfo du cœur. Chaque opération bloque le panneau
  // jusqu'à sa fin ; les membres et leur état sont relus en direct dans l'interface.
  function openTask(firstInfo, cb) {
    if (isModalOpen() || !firstInfo || typeof firstInfo !== 'object') return false;
    // La tâche consultée : tout ce qu'elle a à traiter est lu.
    markTaskSeen(firstInfo.id);
    renderLists(allAgents, lastSelected);
    const m = showModal('task', { task: firstInfo.id });
    const seq = m.dataset.seq;
    const alive = () => isModalOpen() && m.dataset.seq === seq;
    let info = firstInfo;
    // step : panneau ou confirmation de la clôture ; open : worktree dont les options de retrait sont dépliées.
    const ui = { step: 'main', open: null, keep: {}, itemError: '', error: '', notice: null, clean: true, editing: false, talk: '', sig: '', drawnAt: 0 };
    // La mise en attente : formulaire déplié, ce qui y est saisi (survit à un redessin), son erreur.
    Object.assign(ui, { waitOpen: false, waitReason: '', waitIdx: 0, waitError: '' });
    // La tâche telle que l'interface la suit en direct : sa note et son attente changent sans relire git.
    const liveTask = () => tasks.find((t) => t.id === info.id) || info;
    // Clôture : worktrees à supprimer quand même (id → empreinte des changements vus), changements dépliés et lus.
    Object.assign(ui, { force: new Map(), diffOpen: new Set(), diffs: new Map() });
    // Pièces jointes de la consigne à toute l'équipe : elles survivent aux redessins du panneau.
    ui.att = createAttachments({ onError: (msg) => toast(msg, 6000) });
    const tooSoon = () => performance.now() - ui.drawnAt < 400;
    const card = () => $('.modal-card', m);
    const membersOf = (wtId) => allAgents.filter((a) => a.worktreeId === wtId);
    const taskMembers = () => allAgents.filter((a) => a.task === info.id);
    // Signature de ce qui s'affiche des membres : un changement redessine le panneau (sans relire git).
    const memberSig = () => `${taskMembers().map((a) => `${a.id}:${a.state}:${a.worktreeId}`).join('|')}#${liveTask().note || ''}#${JSON.stringify(liveTask().wait || null)}`;
    const idle = () => { delete card()?.dataset.busy; };
    const memberChip = (a) => `<button type="button" class="mem" data-member="${esc(a.id)}" title="${esc(a.mission)}">${stateIcon(a.state, 13)} ${esc(a.name)}</button>`;
    // Redessins automatiques (« live ») : relu après un événement « task » (worktree ajouté, PR, livraison terminée),
    // ou quand un membre change d'état. Jamais pendant une saisie, une opération ou des options de retrait dépliées ;
    // ils ne déplacent pas le focus et ne réarment pas la protection contre les clics trop rapides.
    const typing = () => { const el = document.activeElement; return !!el && m.contains(el) && (el.name === 'tnote' || el.name === 'wreason' || el.name === 'wremind'); };
    const canLive = () => alive() && !isModalBusy() && ui.step === 'main' && !ui.editing && !ui.open && !ui.waitOpen && !typing();
    m.reload = () => { if (canLive()) refresh().then(() => { if (canLive()) draw('live'); }); };
    m.redraw = () => { if (canLive() && memberSig() !== ui.sig) draw('live'); };
    draw();
    return true;

    function setBusy(btn, label, note) {
      const c = card();
      c.dataset.busy = '1';
      c.querySelectorAll('input, button, textarea, select').forEach((x) => { x.disabled = true; });
      if (btn) btn.textContent = label;
      const st = $('.prj-status', c);
      if (st && note) { st.textContent = note; st.hidden = false; }
    }
    async function refresh() {
      const fresh = await Promise.resolve().then(() => cb.onRefresh()).catch(() => null);
      if (fresh && typeof fresh === 'object') info = fresh;
    }
    function noRepeat(c) { c.addEventListener('keydown', (e) => { if (e.repeat && (e.key === 'Enter' || e.key === ' ')) e.preventDefault(); }); }

    // La relecture de la tâche : un inspecteur relit tous ses dépôts ensemble.
    function unreadText(r) {
      const n = (r?.parts || []).reduce((s, p) => s + (Array.isArray(p.missing) ? p.missing.length : p.missing || 0), 0);
      return n ? ` · ${n} fichier${n > 1 ? 's' : ''} non lu${n > 1 ? 's' : ''}` : '';
    }
    function relectureSection(r, worktrees) {
      const running = r && (r.status === 'running' || r.status === 'verifying');
      const done = r?.status === 'done' && r.verdict;
      const comp = r?.complement?.status === 'running' ? r.complement : null;
      const text = running ? (comp ? `${esc(comp.by)} relit les fichiers que ${esc(r.by || 'la relecture')} n’avait pas lus.` : `${esc(r.by || 'Un inspecteur')} relit la tâche.`)
        : done ? `Relue ${esc(ago(r.at))}${r.by ? ` par ${esc(r.by)}` : ''}${r.counts ? ` · ${r.counts.total || 0} remarque${(r.counts.total || 0) > 1 ? 's' : ''}` : ''}${unreadText(r)}.`
          : `Un inspecteur ${esc(SVC.controle.of)} relit ${worktrees.length > 1 ? 'tous les dépôts de la tâche ensemble' : 'le travail de la tâche'}, sans rien modifier, avant la livraison.`;
      return `<section class="tk-rel"><h3>Relecture</h3><div class="tk-rel-row">${stampHtml(r, { small: true })}<span class="muted small">${text}</span><span class="grow"></span>
        <button type="button" class="btn small-btn" data-act="relecture" ${worktrees.length ? '' : 'disabled'}>${r && r.status !== 'stopped' ? 'Voir la relecture' : '🔍 Faire relire la tâche'}</button></div></section>`;
    }

    function wtLi(w, idx) {
      const open = ui.open === w.id;
      const who = membersOf(w.id);
      const status = w.failed ? 'état illisible' : deliveryStatus(w);
      const pr = w.pr?.url ? `<button type="button" class="btn ghost small-btn" data-act="pr">PR #${esc(w.pr.number || '')}</button>` : '';
      const busy = !!w.delivering;
      return `<li class="prj-wt tk-wt${open ? ' open' : ''}" data-i="${idx}">
        <div class="prj-row"><span class="prj-main"><span class="proj-dot" style="--p:${projectColor(w.projectId)}"></span><strong>${esc(w.projectName || projectName(w.projectId))}</strong> · <code>${esc(w.branch)}</code>
          <span class="muted small prj-st" title="${esc(w.path)}">${esc(folderOf(w.path))} · ${esc(status)}${busy ? ' · livraison en cours' : ''}</span></span></div>
        <div class="tk-members">${who.length ? who.map(memberChip).join('') : '<span class="muted small">Personne n’y travaille.</span>'}</div>
        <div class="tk-actions">
          <button type="button" class="btn small-btn" data-act="recruit">+ Recruter ici</button>
          <button type="button" class="btn small-btn" data-act="deliver" ${busy ? 'disabled' : ''} title="Commit, push et pull request de tout le worktree">Livrer</button>
          <button type="button" class="btn small-btn" data-act="review" title="Fichiers changés et diff, dans le Bureau">Voir le code</button>
          <button type="button" class="btn ghost small-btn" data-act="code">VS Code</button>
          <button type="button" class="btn ghost small-btn" data-act="term">Terminal</button>
          ${pr}<span class="grow"></span>
          <button type="button" class="btn ghost small-btn danger" data-act="wt-toggle" aria-expanded="${open}">Retirer</button></div>
        ${open ? `<div class="prj-wt-opts">${who.length ? `<p class="warn small">${esc(andList(who.map((a) => a.name)))} ${who.length > 1 ? 'y travaillent' : 'y travaille'} encore : libère ${who.length > 1 ? 'ces membres' : 'ce membre'} avant de retirer ce worktree.</p>`
          : `<p class="muted small">Le worktree quitte la tâche. Sans suppression, son dossier reste dans les worktrees conservés du projet.</p>${w.failed ? '<p class="warn small">Son état n’a pas pu être lu : il ne peut être que retiré, sans suppression.</p>' : cleanupHtml(w, { withWorktree: true, keep: ui.keep, path: w.path, branch: w.branch })}`}
          <p class="error prj-item-error" role="alert" tabindex="-1" ${ui.itemError ? '' : 'hidden'}>${esc(ui.itemError)}</p>
          <div class="modal-actions"><button type="button" class="btn" data-act="wt-cancel">Annuler</button><button type="button" class="btn primary" data-act="wt-remove" ${who.length || busy ? 'disabled' : ''}>Retirer de la tâche</button></div></div>` : ''}
      </li>`;
    }

    function draw(focus) {
      if (!alive()) return;
      // Ce qui est en cours de saisie survit au redessin.
      const talkEl = $('input[name=talk]', m);
      if (talkEl) ui.talk = talkEl.value;
      const hadTalkFocus = talkEl && document.activeElement === talkEl;
      const live = focus === 'live';
      // Redessin automatique : le focus revient sur le même bouton (même action, même worktree).
      const fa = live ? document.activeElement : null;
      const keepFocus = fa && m.contains(fa) ? { act: fa.dataset?.act, member: fa.dataset?.member, i: fa.closest?.('.tk-wt')?.dataset.i } : null;
      if (!live) ui.drawnAt = performance.now();
      ui.sig = memberSig();
      const worktrees = listOf(info.worktrees).filter((x) => typeof x === 'object');
      if (ui.open && !worktrees.some((w) => w.id === ui.open)) Object.assign(ui, { open: null, keep: {}, itemError: '' });
      const members = taskMembers();
      const errorP = `<p class="error prj-error" role="alert" tabindex="-1" ${ui.error ? '' : 'hidden'}>${esc(ui.error)}</p>`;
      const status = '<p class="muted small prj-status" role="status" hidden></p>';
      const head = `<div class="prj-head"><span class="prj-dot" aria-hidden="true"></span><h2 id="tk-title" tabindex="-1">${esc(info.name || 'Tâche')}</h2>
        <button type="button" class="icon-btn" data-act="close" aria-label="Fermer le panneau de la tâche">×</button></div>`;

      if (ui.step === 'confirm') {
        // Une case « Supprimer quand même » ne vaut que pour les changements vus : s'ils ont changé, elle se décoche.
        for (const [id, key] of ui.force) if (!worktrees.some((w) => w.id === id && (w.changesKey ?? null) === key)) ui.force.delete(id);
        const risky = worktrees.filter((w) => !w.failed && !w.locked && worktreeRisks(w).length);
        const wtClose = (w) => {
          const risks = w.failed || w.locked ? [] : worktreeRisks(w);
          const state = w.failed ? 'état illisible : il sera gardé' : w.locked ? 'verrouillé (git worktree lock) : il sera gardé'
            : risks.length ? worktreeStatus(w) : w.exists === false ? 'dossier déjà supprimé' : 'propre';
          const open = ui.diffOpen.has(w.id);
          return `<li class="cl-wt" data-wt="${esc(w.id)}">
            <div class="prj-row"><span class="prj-main"><span class="proj-dot" style="--p:${projectColor(w.projectId)}"></span><strong>${esc(w.projectName || projectName(w.projectId))}</strong> · <code>${esc(w.branch)}</code>
              <span class="muted small prj-st" title="${esc(w.path)}">${esc(folderOf(w.path))} · ${esc(state)}</span></span></div>
            ${risks.length ? `${risks.map((r) => `<p class="warn small">${r.html}</p>`).join('')}
            <div class="cl-acts">${known(w.files) ? `<button type="button" class="btn small-btn" data-act="diff" aria-expanded="${open}">${open ? 'Masquer les changements' : 'Voir les changements'}</button>` : ''}
              <label class="check"><input type="checkbox" name="force-wt" value="${esc(w.id)}" ${ui.force.has(w.id) ? 'checked' : ''}> Supprimer quand même, avec ces changements</label></div>
            <div class="cl-diff" ${open ? '' : 'hidden'}></div>` : ''}
          </li>`;
        };
        m.innerHTML = `<div class="modal-card wide prj${risky.length ? ' cl-wide' : ''}" role="dialog" aria-modal="true" aria-labelledby="tk-title">
        <h2 id="tk-title" tabindex="-1">Clore la tâche ${esc(info.name)} ?</h2>
        <p>${esc(upperFirst(zone.the))} disparaît ${esc(place.of)} et sa place se libère pour une autre tâche.</p>
        ${members.length ? `<p>${members.length > 1 ? `Ces ${members.length} membres seront libérés (leur session s’arrête)` : 'Ce membre sera libéré (sa session s’arrête)'} :</p>
        <ul class="prj-list">${members.map((a) => `<li><span class="prj-main"><strong>${esc(a.name)}</strong> · ${a.worktreeId ? esc(projectName(a.project)) : 'référent'}</span><span class="prj-state">${stateIcon(a.state, 14)} ${esc(STATES[a.state]?.label || a.state)}</span></li>`).join('')}</ul>` : '<p class="muted small">Personne ne travaille sur cette tâche.</p>'}
        ${worktrees.length ? `<p>${worktrees.length > 1 ? 'Ses worktrees' : 'Son worktree'} :</p><ul class="prj-list cl-wts">${worktrees.map(wtClose).join('')}</ul>` : ''}
        <label class="check"><input type="checkbox" name="clean" ${ui.clean ? 'checked' : ''}> Supprimer les worktrees propres</label>
        <p class="muted small sub">Un worktree qui a des changements non commités, des fichiers ignorés (.env…) ou des commits sur aucune branche est gardé, sauf si tu coches « Supprimer quand même ». Il reste alors dans les worktrees conservés de son projet.</p>
        <p><strong>Les branches ne sont jamais supprimées.</strong> Pense à livrer avant de clore.</p>
        ${errorP}${status}
        <div class="modal-actions"><button type="button" class="btn" data-act="back">Annuler</button><button type="button" class="btn primary danger" data-act="close-go">Clore la tâche</button></div>
      </div>`;
        const c = card();
        noRepeat(c);
        const clean = $('input[name=clean]', c);
        clean.addEventListener('change', () => { ui.clean = clean.checked; });
        c.querySelectorAll('input[name=force-wt]').forEach((x) => x.addEventListener('change', () => {
          const w = worktrees.find((y) => y.id === x.value);
          if (x.checked && w) ui.force.set(w.id, w.changesKey ?? null); else ui.force.delete(x.value);
        }));
        c.querySelectorAll('.cl-wt').forEach((li) => {
          const id = li.dataset.wt, btn = $('[data-act=diff]', li), box = $('.cl-diff', li);
          if (!btn || !box) return;
          btn.addEventListener('click', () => {
            if (isModalBusy()) return;
            const open = !ui.diffOpen.has(id);
            if (open) ui.diffOpen.add(id); else ui.diffOpen.delete(id);
            box.hidden = !open;
            btn.setAttribute('aria-expanded', String(open));
            btn.textContent = open ? 'Masquer les changements' : 'Voir les changements';
            if (open) showChanges(id, box);
          });
          if (ui.diffOpen.has(id)) showChanges(id, box);
        });
        $('[data-act=back]', c).addEventListener('click', () => { if (isModalBusy()) return; ui.step = 'main'; ui.error = ''; draw('close-task'); });
        // Le cœur refuse si les membres ne sont plus exactement ceux affichés ici.
        const shown = members.map((a) => a.id);
        $('[data-act=close-go]', c).addEventListener('click', (e) => closeTask(e.currentTarget, shown));
        setTimeout(() => { if (alive()) (ui.error ? $('.prj-error', c) : $('#tk-title', c))?.focus(); }, 30);
        return;
      }

      const others = projects.filter((p) => !worktrees.some((w) => w.projectId === p.id));
      const notice = ui.notice ? `<div class="dlv-result prj-notice" role="status" tabindex="-1"><p class="ok-line">${esc(ui.notice.text)}</p>${ui.notice.warning ? `<p class="warn small">${esc(ui.notice.warning)}</p>` : ''}${ui.notice.offerBrief && members.length ? '<button type="button" class="btn small-btn" data-act="send-brief">Envoyer le nouveau brief à l’équipe</button>' : ''}</div>` : '';
      const lt = liveTask();
      const w = lt.wait || null;
      const waitHtml = w
        ? `<div class="tk-wait${w.due ? ' due' : ''}"><span>${w.due ? '⏰' : '⏸'} ${esc(waitText(w))}</span><span class="grow"></span><button type="button" class="btn small-btn primary" data-act="wait-end" title="Elle sort de l’attente ; ses membres se réveillent à ta prochaine consigne">Reprendre</button></div>`
        : ui.waitOpen ? `<div class="tk-waitform">
            <input name="wreason" type="text" maxlength="120" value="${esc(ui.waitReason)}" placeholder="Ce qu’elle attend : relecture de la PR, retour client…" aria-label="Ce que la tâche attend" autocomplete="off">
            <select name="wremind" aria-label="Rappel">${remindChoices().map((ch, i) => `<option value="${i}" ${i === ui.waitIdx ? 'selected' : ''}>${esc(ch.label)}</option>`).join('')}</select>
            <button type="button" class="btn small-btn primary" data-act="wait-ok">Mettre en attente</button>
            <button type="button" class="btn ghost small-btn" data-act="wait-cancel">Annuler</button>
            <p class="muted small">Ses membres s’endorment tout de suite (sessions fermées, avec ce qu’elles avaient lancé). Une consigne à l’un d’eux la remet au travail ; une PR fusionnée te la ramène.</p>
            ${ui.waitError ? `<p class="error small" role="alert">${esc(ui.waitError)}</p>` : ''}</div>`
          : '<div class="tk-wait none"><button type="button" class="btn ghost small-btn" data-act="wait-open" title="Elle attend quelque chose qui ne dépend pas de l’équipe : ses membres s’endorment, un rappel te la ramène">⏸ Mettre en attente…</button></div>';
      const stateHtml = `<section class="tk-state"><h3>Où en est la tâche</h3>
        <input name="tnote" class="tk-note" type="text" maxlength="200" value="${esc(lt.note || '')}" placeholder="En une ligne : prochaine étape, ce qui reste… (Entrée pour enregistrer)" aria-label="Où en est la tâche, en une ligne" autocomplete="off">
        ${waitHtml}</section>`;
      const briefHtml = ui.editing
        ? `<label>Nom<input name="tname" value="${esc(info.name || '')}" maxlength="80" autocomplete="off"></label>
           <label>Brief<textarea name="brief" rows="7">${esc(info.brief || '')}</textarea></label>
           <div class="modal-actions"><button type="button" class="btn" data-act="edit-cancel">Annuler</button><button type="button" class="btn primary" data-act="edit-save">Enregistrer</button></div>`
        : info.brief ? `<pre class="req-full tk-brief">${esc(info.brief)}</pre>` : '<p class="muted small">Aucun brief. Écris-y le contrat d’API et les décisions communes : chaque membre le reçoit au démarrage de sa session.</p>';
      m.innerHTML = `<div class="modal-card wide prj tk" role="dialog" aria-modal="true" aria-labelledby="tk-title">
      ${head}
      <p class="muted small">Branche <code>${esc(info.branch || '')}</code> · ${members.length} membre${members.length > 1 ? 's' : ''}</p>
      ${notice}
      ${stateHtml}
      <section><div class="tk-sec-head"><h3>Brief pour l’équipe</h3>${ui.editing ? '' : '<button type="button" class="btn ghost small-btn" data-act="edit">Modifier</button>'}</div>${briefHtml}</section>
      ${members.filter((a) => !a.worktreeId).map((a) => `<section><h3><span class="tag-lead" aria-hidden="true">★</span> Référent</h3><div class="tk-members">${memberChip(a)}<span class="muted small">supervise toute la tâche, sans worktree${(() => { const n = allAgents.filter((x) => x.leadId === a.id).length; return n ? ` · ${n} recrue${n > 1 ? 's' : ''}` : ''; })()}</span></div></section>`).join('')}
      <section><h3>Worktrees${worktrees.length ? ` (${worktrees.length})` : ''}</h3>
        ${worktrees.length ? `<ul class="prj-list">${worktrees.map(wtLi).join('')}</ul>` : '<p class="muted small">Aucun worktree : ajoute un dépôt à la tâche.</p>'}
        <div class="tk-add">${others.length ? `<select name="add" aria-label="Dépôt à ajouter">${others.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('')}</select>
          <button type="button" class="btn small-btn" data-act="add">Ajouter à la tâche</button>` : ''}
          <button type="button" class="btn ghost small-btn" data-act="pick">+ Brancher un dépôt…</button></div></section>
      ${relectureSection(info.review, worktrees)}
      <section><h3>Consigne à toute l’équipe</h3>
        <form class="talk tk-talk"><button type="button" class="btn ghost att-btn" data-pick title="${esc(ATTACH_HINT)}" aria-label="Joindre des fichiers ou des images" ${members.length ? '' : 'disabled'}>${CLIP}</button><input name="talk" placeholder="${members.length ? 'Par exemple : la route devient POST /api/v2/favoris' : 'Personne à prévenir pour l’instant'}" autocomplete="off" ${members.length ? '' : 'disabled'}><button class="btn tk-send" ${members.length ? '' : 'disabled'}>Envoyer à tous</button></form>
        <ul class="att-list" hidden></ul>
        <p class="muted small">Chaque membre la reçoit comme une consigne, même s’il est en pause (sa session reprend). Les pièces jointes sont lisibles par toute l’équipe.</p></section>
      ${errorP}${status}
      <div class="modal-actions prj-actions"><button type="button" class="btn danger" data-act="close-task">Clore la tâche</button><span class="grow"></span><button type="button" class="btn" data-act="close">Fermer</button></div>
    </div>`;
      const c = card();
      noRepeat(c);
      if (info.color) $('.prj-dot', c).style.setProperty('--project', String(info.color));
      c.querySelectorAll('[data-act=close]').forEach((b) => b.addEventListener('click', () => { if (!isModalBusy()) closeRecruit(); }));
      c.querySelectorAll('[data-member]').forEach((b) => b.addEventListener('click', () => { if (isModalBusy()) return; const id = b.dataset.member; closeRecruit(); cb.onSelectMember(id); }));
      $('[data-act=edit]', c)?.addEventListener('click', () => { if (isModalBusy()) return; Object.assign(ui, { editing: true, notice: null, error: '' }); draw('brief'); });
      $('[data-act=edit-cancel]', c)?.addEventListener('click', () => { if (isModalBusy()) return; ui.editing = false; ui.error = ''; draw(); });
      $('[data-act=edit-save]', c)?.addEventListener('click', (e) => saveBrief(e.currentTarget));
      $('[data-act=send-brief]', c)?.addEventListener('click', (e) => sendToAll(e.currentTarget, `Le brief de la tâche a changé. Voici la nouvelle version, à respecter à partir de maintenant :\n\n${info.brief || '(brief vide)'}`, 'Nouveau brief envoyé'));
      $('[data-act=add]', c)?.addEventListener('click', (e) => addProject(e.currentTarget, $('select[name=add]', c).value));
      $('[data-act=pick]', c).addEventListener('click', (e) => pickAndAdd(e.currentTarget));
      $('[data-act=relecture]', c)?.addEventListener('click', () => { if (!isModalBusy()) { closeRecruit(); cb.onRelecture?.(info.id); } });
      // La note : enregistrée par Entrée ou en quittant le champ ; Échap annule la saisie sans fermer le panneau.
      const noteIn = $('input[name=tnote]', c);
      noteIn.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); noteIn.blur(); }
        else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); noteIn.value = liveTask().note || ''; noteIn.blur(); }
      });
      noteIn.addEventListener('change', () => saveNote(noteIn.value));
      const closeWait = () => Object.assign(ui, { waitOpen: false, waitReason: '', waitIdx: 0, waitError: '' });
      $('[data-act=wait-open]', c)?.addEventListener('click', () => { if (isModalBusy()) return; Object.assign(ui, { waitOpen: true, waitError: '', notice: null }); draw('wait'); });
      $('[data-act=wait-cancel]', c)?.addEventListener('click', () => { if (isModalBusy()) return; closeWait(); draw('wait-done'); });
      $('[data-act=wait-ok]', c)?.addEventListener('click', (e) => putOnWait(e.currentTarget));
      $('[data-act=wait-end]', c)?.addEventListener('click', (e) => endWait(e.currentTarget));
      const reasonIn = $('input[name=wreason]', c);
      reasonIn?.addEventListener('input', () => { ui.waitReason = reasonIn.value; });
      $('select[name=wremind]', c)?.addEventListener('change', (e) => { ui.waitIdx = +e.currentTarget.value || 0; });
      $('.tk-waitform', c)?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && e.target.name === 'wreason') { e.preventDefault(); putOnWait($('[data-act=wait-ok]', c)); }
        else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeWait(); draw('wait-done'); }
      });
      $('[data-act=close-task]', c).addEventListener('click', async (e) => {
        if (isModalBusy()) return;
        Object.assign(ui, { error: '', notice: null });
        setBusy(e.currentTarget, 'Lecture…');
        await refresh();
        if (!alive()) return;
        idle();
        Object.assign(ui, { step: 'confirm', force: new Map(), diffOpen: new Set(), diffs: new Map() });
        draw();
      });
      const talkForm = $('form.tk-talk', c);
      const talkInput = $('input[name=talk]', c);
      talkInput.value = ui.talk;
      if (hadTalkFocus) talkInput.focus();
      if (members.length) ui.att.mount({ list: $('.att-list', talkForm.parentElement), button: $('[data-pick]', talkForm), drop: talkForm.parentElement, paste: talkInput });
      talkForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const text = talkInput.value.trim();
        if (text || ui.att.count()) sendToAll($('.tk-send', talkForm), text, 'Consigne envoyée', true, ui.att);
      });
      c.querySelectorAll('.tk-wt').forEach((li) => {
        const w = worktrees[+li.dataset.i];
        const on = (act, fn) => $(`[data-act=${act}]`, li)?.addEventListener('click', (e) => { if (!isModalBusy()) fn(e); });
        on('recruit', () => cb.onRecruit(w.id));
        on('deliver', () => { closeRecruit(); cb.onDeliver(w.id); });
        on('review', () => { closeRecruit(); cb.onReview?.(w.id); });
        on('code', () => cb.onOpenWork(w.id));
        on('term', () => cb.onTerminal(w.id));
        on('pr', () => cb.onOpenPr(w.id));
        on('wt-toggle', () => {
          const same = ui.open === w.id;
          Object.assign(ui, { open: same ? null : w.id, keep: {}, itemError: '', error: '' });
          draw(same ? `toggle:${li.dataset.i}` : 'opts');
        });
        on('wt-cancel', () => { Object.assign(ui, { open: null, keep: {}, itemError: '' }); draw(`toggle:${li.dataset.i}`); });
        const box = $('.cleanup', li);
        if (box) wireCleanup(box);
        on('wt-remove', (e) => removeWt(w, box, li, e.currentTarget));
      });
      if (live) {
        if (keepFocus && !hadTalkFocus) {
          const scope = keepFocus.i != null ? $(`.tk-wt[data-i="${keepFocus.i}"]`, c) : c;
          const sel = keepFocus.member ? `[data-member="${CSS.escape(keepFocus.member)}"]` : keepFocus.act ? `[data-act="${CSS.escape(keepFocus.act)}"]` : null;
          (sel && scope?.querySelector(sel))?.focus();
        }
        return;
      }
      setTimeout(() => {
        if (!alive() || hadTalkFocus) return;
        // Options dépliées : le focus va sur « Annuler », jamais sur le bouton qui retire.
        const target = focus === 'close-task' ? $('[data-act=close-task]', c)
          : focus === 'brief' ? $('textarea[name=brief]', c)
            : focus === 'opts' ? $('.tk-wt.open [data-act=wt-cancel]', c)
              : focus?.startsWith?.('toggle:') ? $(`.tk-wt[data-i="${focus.slice(7)}"] [data-act=wt-toggle]`, c)
                : focus === 'item-error' ? $('.prj-item-error', c)
                  : focus === 'wait' ? $('input[name=wreason]', c)
                  : focus === 'wait-done' ? $('.tk-state .tk-wait button', c)
                  : focus === 'talk' ? talkInput
                    : ui.error ? $('.prj-error', c) : ui.notice ? $('.prj-notice', c) : focus === 'none' ? null : $('#tk-title', c);
        target?.focus();
      }, 30);
    }

    // La note « où en est la tâche » : enregistrée sans bloquer le panneau (le tableau la montre aussi).
    async function saveNote(value) {
      const v = String(value || '').replace(/\s+/g, ' ').trim();
      if ((liveTask().note || '') === v) return;
      try { await cb.onUpdate({ note: v }); } catch (ex) { toast(ex?.message || String(ex), 6000); }
    }

    // Mise en attente : ses membres s'endorment ; refusée si l'un d'eux travaille encore (le cœur le dit).
    async function putOnWait(btn) {
      if (isModalBusy() || !btn) return;
      const reason = ui.waitReason.trim();
      if (!reason) { ui.waitError = 'Dis en quelques mots ce que la tâche attend.'; draw('wait'); return; }
      const at = remindChoices()[ui.waitIdx]?.at ?? null;
      setBusy(btn, 'Mise en attente…');
      try {
        await cb.onWait({ reason, remindAt: at });
        Object.assign(ui, { waitOpen: false, waitReason: '', waitIdx: 0, waitError: '', notice: { text: 'Tâche en attente : ses membres sont en veille. Une consigne à l’un d’eux, ou « Reprendre », la remet au travail.' } });
      } catch (ex) { ui.waitError = ex?.message || String(ex); }
      if (!alive()) return;
      idle();
      draw(ui.waitError ? 'wait' : undefined);
    }

    // Reprise : la tâche sort de l'attente ; ses membres restent en veille jusqu'à la prochaine consigne.
    async function endWait(btn) {
      if (isModalBusy()) return;
      setBusy(btn, 'Reprise…');
      try {
        await cb.onEndWait();
        ui.notice = { text: 'La tâche reprend. Ses membres se réveillent à ta prochaine consigne.' };
      } catch (ex) { ui.error = ex?.message || String(ex); }
      if (!alive()) return;
      idle();
      draw();
    }

    async function saveBrief(btn) {
      if (isModalBusy()) return;
      const c = card();
      const name = $('input[name=tname]', c).value.trim();
      const brief = $('textarea[name=brief]', c).value;
      if (!name) { ui.error = 'Donne un nom à la tâche.'; $('.prj-error', c).textContent = ui.error; $('.prj-error', c).hidden = false; return; }
      const changed = brief.trim() !== String(info.brief || '').trim();
      setBusy(btn, 'Enregistrement…');
      try {
        await cb.onUpdate({ name, brief });
        Object.assign(ui, { editing: false, error: '', notice: changed ? { text: 'Brief enregistré. Les membres le recevront au prochain démarrage de leur session.', offerBrief: true } : { text: 'Tâche enregistrée.' } });
        await refresh();
      } catch (ex) { ui.error = ex?.message || String(ex); }
      if (!alive()) return;
      idle();
      draw();
    }

    // att : pièces jointes du message (consigne à toute l'équipe) ; elles restent en place si l'envoi échoue.
    async function sendToAll(btn, text, label, clear = false, att = null) {
      if (isModalBusy() || tooSoon()) return;
      setBusy(btn, 'Envoi…');
      const n = att?.count() || 0;
      try {
        const res = n ? await sendWith(att, (files) => cb.onTalkAll(text, files)) : await cb.onTalkAll(text);
        const failed = listOf(res?.failed).filter((x) => typeof x === 'object');
        if (clear) ui.talk = '';
        Object.assign(ui, { error: '', notice: { text: `${label}${n ? ` avec ${filesLabel(n)}` : ''} à ${andList(listOf(res?.sent).map(String))}.`, warning: failed.length ? `Non envoyée à ${failed.map((x) => `${x.name} (${x.error})`).join(', ')}.` : '' } });
        toast(ui.notice.text, 4000);
      } catch (ex) { ui.error = ex?.message || String(ex); }
      if (!alive()) return;
      idle();
      draw(clear ? 'talk' : undefined);
    }

    async function addProject(btn, pid) {
      if (isModalBusy() || !pid) return;
      const name = projectName(pid);
      setBusy(btn, 'Création du worktree…', `Création du worktree de ${name}…`);
      try {
        const res = await cb.onAddProject(pid);
        // Copie principale qui n'a pas pu être mise à jour avant la création : le worktree existe, on dit d'où il part.
        const notes = listOf(res?.notes).map((n) => String(n).trim()).filter(Boolean).map((n) => `${n[0].toUpperCase()}${n.slice(1)}.`);
        Object.assign(ui, { error: '', notice: { text: `${name} ajouté à la tâche, avec son worktree sur ${info.branch}.`, warning: notes.join(' ') } });
      } catch (ex) { ui.error = ex?.message || String(ex); }
      await refresh();
      if (!alive()) return;
      idle();
      draw();
    }

    async function pickAndAdd(btn) {
      if (isModalBusy()) return;
      btn.disabled = true;
      let p = null;
      try { p = await cb.onPickProject(); } catch (ex) { ui.error = ex?.message || String(ex); }
      if (!alive()) return;
      btn.disabled = false;
      if (p?.id && !listOf(info.worktrees).some((w) => w.projectId === p.id)) return addProject(card().querySelector('[data-act=pick]'), p.id);
      draw();
    }

    async function removeWt(w, box, li, btn) {
      if (isModalBusy() || tooSoon()) return;
      const o = box ? readCleanup(box) : { removeWorktree: false, force: false, deleteBranch: false, forceBranch: false };
      const problem = box ? cleanupProblem(w, o, true) : null;
      const itemErr = $('.prj-item-error', li);
      if (problem) {
        itemErr.textContent = problem.msg;
        itemErr.hidden = false;
        (box.querySelector(`input[name="${problem.field}"]`) || itemErr).focus();
        return;
      }
      itemErr.hidden = true;
      setBusy(btn, 'Retrait…', o.removeWorktree ? `Suppression du worktree ${folderOf(w.path)}…` : `Retrait du worktree ${folderOf(w.path)}…`);
      let focus;
      try {
        const res = await cb.onRemoveWorktree(w.id, o);
        const text = detachSummary(res, w);
        Object.assign(ui, { open: null, keep: {}, itemError: '', error: '', notice: { text, warning: res?.warning ? String(res.warning) : '' } });
        toast(text, 4000);
      } catch (ex) {
        Object.assign(ui, { keep: { ...o, sig: box?.dataset.sig }, itemError: ex?.message || String(ex), notice: null });
        focus = 'item-error';
      }
      await refresh();
      if (!alive()) return;
      idle();
      draw(focus);
    }

    async function closeTask(btn, releaseMembers) {
      if (isModalBusy() || tooSoon()) return;
      const removeCleanWorktrees = !!$('input[name=clean]', card())?.checked;
      ui.clean = removeCleanWorktrees;
      setBusy(btn, 'Clôture…', releaseMembers.length ? 'Les sessions des membres se ferment : ça peut prendre quelques secondes.' : 'Clôture de la tâche…');
      try {
        const res = await cb.onClose({ releaseMembers, removeCleanWorktrees, forceWorktrees: Object.fromEntries(ui.force) });
        if (alive()) { idle(); closeRecruit(); }
        toast(closeSummary(res, info), 10000);
      } catch (ex) {
        ui.error = ex?.message || String(ex);
        await refresh();
        if (!alive()) return;
        // Les changements sont relus : ce qui est affiché doit correspondre à ce qui serait supprimé.
        ui.diffs = new Map();
        idle();
        draw();
      }
    }

    // Changements non commités d'un worktree, dans la clôture : la liste des fichiers, et le diff du fichier choisi.
    async function showChanges(id, box) {
      if (!ui.diffs.has(id)) {
        box.innerHTML = '<p class="vw-note">Lecture des changements…</p>';
        try {
          const data = await cb.onChanges(id);
          ui.diffs.set(id, { data, sel: data?.files?.[0]?.path || null, html: new Map() });
        } catch (ex) {
          if (box.isConnected) box.innerHTML = `<p class="vw-note error">${esc(ex?.message || String(ex))}</p>`;
          return;
        }
      }
      if (box.isConnected) drawChanges(id, box);
    }
    function drawChanges(id, box) {
      const d = ui.diffs.get(id);
      const files = listOf(d.data?.files);
      if (!files.length) { box.innerHTML = '<p class="vw-note">Plus rien de non commité.</p>'; return; }
      box.innerHTML = `<ul class="vw-files cl-files" role="listbox" aria-label="Fichiers non commités">${files.map((f) => `<li role="option" tabindex="0" data-path="${esc(f.path)}" aria-selected="${f.path === d.sel}" class="${f.path === d.sel ? 'sel' : ''}" title="${esc(f.orig ? `${f.orig} → ${f.path}` : f.path)}">${changeItemHtml(f)}</li>`).join('')}${d.data.truncated ? '<li class="vw-empty">Liste coupée : ouvre le worktree pour tout voir.</li>' : ''}</ul>
        <div class="vw-code cl-code" tabindex="0" aria-label="Modifications du fichier choisi"></div>`;
      box.querySelectorAll('li[data-path]').forEach((li) => {
        const pick = () => {
          if (isModalBusy()) return;
          d.sel = li.dataset.path;
          box.querySelectorAll('li[data-path]').forEach((x) => { const on = x === li; x.classList.toggle('sel', on); x.setAttribute('aria-selected', String(on)); });
          showDiff(id, box);
        };
        li.addEventListener('click', pick);
        li.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } });
      });
      showDiff(id, box);
    }
    async function showDiff(id, box) {
      const d = ui.diffs.get(id);
      const code = $('.cl-code', box);
      const f = listOf(d?.data?.files).find((x) => x.path === d.sel);
      if (!code || !f) return;
      const cached = d.html.get(f.path);
      if (cached) { code.innerHTML = cached; code.scrollTop = 0; return; }
      code.innerHTML = '<p class="vw-note">Chargement…</p>';
      try {
        const res = await cb.onFile(id, f.path, { orig: f.orig || null, untracked: !!f.untracked });
        const html = await fileDiffHtml(res, f.path);
        d.html.set(f.path, html);
        if (code.isConnected && d.sel === f.path) { code.innerHTML = html; code.scrollTop = 0; }
      } catch (ex) {
        if (code.isConnected && d.sel === f.path) code.innerHTML = `<p class="vw-note error">${esc(ex?.message || String(ex))}</p>`;
      }
    }
  }

  // Un projet débranché (ici ou ailleurs) : la modale qui le concerne se ferme, sauf pendant une opération,
  // qui se termine d'elle-même. Dans le recrutement, le dépôt disparaît simplement de la liste.
  function forgetProject(pid) {
    if (!isModalOpen()) return;
    const m = $('#modal', root);
    if (m.dataset.kind === 'recruit') {
      const sel = $('select[name=where]', m);
      const opt = sel && [...sel.options].find((o) => o.value === `p:${pid}`);
      if (!opt) return;
      const was = opt.selected;
      opt.remove();
      if (was) sel.dispatchEvent(new Event('change'));
      return;
    }
    if (m.dataset.kind === 'new-task') {
      m.querySelector(`input[name=project][value="${CSS.escape(pid)}"]`)?.closest('label')?.remove();
      return;
    }
    if (m.dataset.kind === 'projects' && !isModalBusy()) { closeRecruit(); return; }
    if (m.dataset.project === pid && !isModalBusy() && !isModalFinished()) closeRecruit();
  }
  // Une tâche close : ses modales (panneau, recrutement, livraison, libération) n'ont plus d'objet.
  function forgetTask(tid) {
    if (!isModalOpen()) return;
    const m = $('#modal', root);
    if (m.dataset.kind === 'recruit') {
      const sel = $('select[name=task]', m);
      const opt = sel && [...sel.options].find((o) => o.value === tid);
      if (!opt) return;
      const was = opt.selected;
      opt.remove();
      const next = [...sel.options].find((o) => !o.disabled);
      if (!next) { closeRecruit(); return; }
      if (was) { sel.value = next.value; sel.dispatchEvent(new Event('change')); }
      return;
    }
    if (m.dataset.task === tid && !isModalBusy() && !isModalFinished()) closeRecruit();
  }
  // Tâche modifiée (worktree ajouté ou retiré, PR, livraison terminée) : son panneau ouvert se relit.
  function taskChanged(tid) {
    const m = $('#modal', root);
    if (isModalOpen() && m.dataset.kind === 'task' && m.dataset.task === tid) m.reload?.();
  }
  // Un membre parti : sa modale de libération n'a plus d'objet (sauf résultat à lire).
  function forgetAgent(id) {
    personFiles.get(id)?.clear();
    personFiles.delete(id);
    drafts.delete(id);
    if (!isModalOpen()) return;
    const m = $('#modal', root);
    if (m.dataset.kind === 'release' && m.dataset.agent === id && !isModalBusy() && !isModalFinished()) closeRecruit();
  }

  // La visite guidée (visite.js) : d'elle-même à la première ouverture (main.js), ou par le menu ⋯. L'étape du menu
  // l'ouvre ; la fin le referme. Sans tâche, la dernière étape propose d'ouvrir la première.
  let store = null;
  try { store = localStorage; } catch { /* stockage indisponible */ }
  const visite = createVisite(root, { storage: store, onStep: (step) => setMenu(!!step?.menu) });
  function startVisite() {
    if (isModalOpen()) return false;
    visite.start(etapes({ words: univers.words, services: SVC, simulated: curMode !== 'real', canStop: !!onStop, univers: surfaces.length > 1 }),
      { finale: tasks.length ? null : { label: 'Ouvrir ma première tâche', run: () => onNewTask() } });
    return true;
  }

  return {
    render, setThemeButton, startVisite, setHour, setNotifyButton, showPerson, addLog, focusReply, openViewer, workChanged, openBranches, openProcesses, processesChanged, setProcessInfo, urlsForWorktree, toast, tooltip, openRecruit, closeRecruit, isModalOpen, setMode, setCost, setLimits,
    openDelivery, isModalBusy, openRelease, openProject, openProjects, openNewTask, openTask, forgetProject, forgetTask, forgetAgent, taskChanged,
    openPanel, openArchives, openRelecture, openControle, openSkills, openSupport, openTableau, panelChanged,
  };
}
