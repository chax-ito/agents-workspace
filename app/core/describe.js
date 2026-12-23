// Traduit l'activité d'un agent (appels d'outils de Claude Code) en phrases courtes pour le Bureau.
import fs from 'node:fs';
import path from 'node:path';

const short = (p) => (p ? String(p).split(/[\\/]/).filter(Boolean).slice(-2).join('/') : '');
const clip = (s, n = 80) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const isUp = (r) => r === '..' || r.startsWith(`..${path.sep}`) || path.isAbsolute(r);
// Chemin réseau ou de périphérique (\\hôte\partage, //hôte/partage, \\?\UNC\…, \\.\pipe\…) : jamais passé à fs.
// Rien que l'ouvrir lance une connexion SMB vers un hôte choisi par le modèle, avant toute autorisation :
// le bureau gèlerait une vingtaine de secondes et Windows y enverrait les identifiants du chef.
const remote = (p) => /^[\\/]{2}/.test(String(p ?? ''));

// Forme canonique d'un chemin (noms longs au lieu des noms courts 8.3, vraie casse, liens résolus).
// Pour un fichier pas encore créé, on part du plus proche dossier existant.
function canon(p) {
  if (remote(p)) return path.resolve(p);
  const tail = [];
  let head = path.resolve(p);
  for (let i = 0; i < 64; i++) {
    try { return path.join(fs.realpathSync.native(head), ...tail); } catch { /* on remonte d'un cran */ }
    const up = path.dirname(head);
    if (up === head) break;
    tail.unshift(path.basename(head));
    head = up;
  }
  return path.resolve(p);
}

// Où est ce chemin par rapport au worktree : { rel } (avec des /) s'il est dedans, { abs } sinon.
// Sans worktree connu, null : on ne peut rien dire.
function locate(p, cwd) {
  if (!p || !cwd) return null;
  const abs = path.resolve(cwd, String(p));
  let r = path.relative(cwd, abs);
  // Comparaison texte d'abord (casse et / ou \ déjà gérés) ; les formes canoniques seulement si elle échoue,
  // et jamais pour un chemin réseau (il reste alors « hors du worktree »).
  if (isUp(r) && !remote(p) && !remote(abs) && !remote(cwd)) r = path.relative(canon(cwd), canon(abs));
  return isUp(r) ? { inside: false, abs } : { inside: true, rel: r.split(path.sep).join('/') };
}

// Le chemin p (relatif à cwd) est-il dans le dossier root, ou root lui-même ? Jamais pour un chemin réseau.
// Sert à reconnaître les autres worktrees de la tâche, lisibles sans demander. Ne lève jamais d'exception.
export function isWithin(p, root, cwd = '') {
  try {
    if (!p || !root || remote(p) || remote(root) || remote(cwd)) return false;
    const abs = path.resolve(cwd || root, String(p));
    if (remote(abs)) return false;
    let r = path.relative(root, abs);
    if (isUp(r)) r = path.relative(canon(root), canon(abs));
    return !isUp(r);
  } catch { return false; }
}

// Chemin court pour une phrase d'activité : relatif au worktree quand on le connaît.
function shown(p, cwd) {
  const loc = locate(p, cwd);
  if (!loc) return short(p);
  return loc.inside ? loc.rel || '.' : `…/${short(p)} (hors du worktree)`;
}

// Appelées sur chaque outil et dans canUseTool : elles ne doivent jamais lever d'exception.
export function describeTool(name, input, worktreePath = '') {
  try { return toolLine(name, input, worktreePath); } catch { return `Utilise ${name}`; }
}

// Claude in Chrome : ce que le membre fait dans le navigateur du chef.
const CHROME = 'mcp__claude-in-chrome__';
function chromeAction(tool, i) {
  const act = String(i.action || '');
  switch (tool) {
    case 'navigate': return i.url === 'back' ? 'Revient à la page précédente' : i.url === 'forward' ? 'Passe à la page suivante' : `Ouvre ${clip(i.url, 60)}`;
    case 'computer':
      if (act === 'screenshot') return 'Regarde la page';
      if (act === 'zoom') return 'Regarde la page de près';
      if (act.startsWith('scroll')) return 'Fait défiler la page';
      if (act === 'type') return `Tape « ${clip(i.text, 40)} »`;
      if (act === 'key') return `Appuie sur ${clip(i.text, 30)}`;
      if (act === 'left_click_drag') return 'Fait glisser un élément';
      if (act.endsWith('click')) return 'Clique dans la page';
      if (act === 'hover') return 'Survole un élément';
      if (act === 'wait') return 'Attend que la page réagisse';
      return `Agit dans la page (${clip(act, 20)})`;
    case 'form_input': return 'Remplit un champ de formulaire';
    case 'javascript_tool': return 'Exécute du JavaScript dans la page';
    case 'read_page': case 'get_page_text': case 'find': return 'Lit la page';
    case 'read_console_messages': return 'Lit la console';
    case 'read_network_requests': return 'Lit les requêtes réseau';
    case 'tabs_context_mcp': return 'Regarde ses onglets';
    case 'tabs_create_mcp': return 'Ouvre un onglet';
    case 'tabs_close_mcp': return 'Ferme un onglet';
    case 'browser_batch': { const n = Array.isArray(i.actions) ? i.actions.length : 0; return `Enchaîne ${n} action${n > 1 ? 's' : ''}`; }
    default: return `Utilise ${tool}`;
  }
}

// Les outils du référent (serveur MCP du Bureau).
const TEAM = 'mcp__bureau__';
const PROFILES = { senior: 'Senior (Opus)', poly: 'Polyvalent (Sonnet)', junior: 'Junior rapide (Haiku)' };
const AUTONOMIES = { ask: 'demande avant chaque commande', edits: 'autonome sur les fichiers', plan: 'plan à valider d’abord', auto: 'mode auto' };
function teamAction(tool, i) {
  switch (tool) {
    case 'equipe': return 'Fait le point sur son équipe';
    case 'recruter': return `Recrute un membre : ${clip(i.mission, 60)}`;
    case 'consigne': return `Écrit à ${clip(i.membre, 30)}`;
    case 'compte_rendu': return `Lit le compte rendu de ${clip(i.membre, 30)}`;
    default: return `Utilise ${tool}`;
  }
}

function toolLine(name, input, worktreePath) {
  const i = input || {};
  if (String(name).startsWith(CHROME)) return `Chrome : ${chromeAction(name.slice(CHROME.length), i)}`;
  if (String(name).startsWith(TEAM)) return teamAction(name.slice(TEAM.length), i);
  switch (name) {
    case 'Read': return `Lit ${shown(i.file_path, worktreePath)}`;
    case 'Edit': case 'MultiEdit': return `Modifie ${shown(i.file_path, worktreePath)}`;
    case 'Write': return `Écrit ${shown(i.file_path, worktreePath)}`;
    case 'NotebookEdit': return `Modifie ${shown(i.notebook_path, worktreePath)}`;
    // La description d'une commande est déjà une action (« Lancer les tests ») : on ne la préfixe pas.
    case 'Bash': case 'PowerShell': return i.description ? cap(clip(i.description, 60)) : `Lance ${clip(i.command, 60)}`;
    case 'Grep': return `Cherche « ${clip(i.pattern, 40)} »`;
    case 'Glob': return `Cherche des fichiers ${clip(i.pattern, 40)}`;
    case 'WebFetch': return `Consulte ${clip(i.url, 60)}`;
    case 'WebSearch': return `Recherche sur le web : ${clip(i.query, 50)}`;
    case 'TodoWrite': case 'TaskCreate': case 'TaskUpdate': return 'Met à jour sa liste de tâches';
    case 'Agent': case 'Task': return `Délègue : ${clip(i.description, 50)}`;
    default: return name.startsWith('mcp__') ? `Utilise ${name.split('__').slice(1).join(' › ')}` : `Utilise ${name}`;
  }
}

const MAX_FULL = 20000;
const full = (s) => { const t = String(s ?? ''); return t.length > MAX_FULL ? `${t.slice(0, MAX_FULL)}\n… (tronqué : ${t.length} caractères au total)` : t; };
const lines = (s) => { const n = String(s ?? '').split('\n').length; return `${n} ligne${n > 1 ? 's' : ''}`; };
const ALL = 'ATTENTION : remplace TOUTES les occurrences de ce passage dans le fichier.';

// Le fichier existe-t-il ? null quand on ne peut pas le savoir sans risque (chemin réseau, erreur).
function exists(abs) {
  if (!abs || remote(abs)) return null;
  try { return fs.existsSync(abs); } catch { return null; }
}

// Demande de permission : { tool, detail, why, full, outside } affichés dans « À traiter », la fiche et le dialogue.
// « full » contient ce qui sera vraiment exécuté ou écrit, sans transformation.
// « said » : ce que Claude a écrit juste avant de demander, quand on l'a. Il peut parler d'autre chose :
// « why » commence donc toujours par l'effet réel de la demande, et la phrase de Claude vient après.
export function describeRequest(name, input, cwd = '', said = '') {
  try { return request(name, input, cwd, said); } catch {
    // Entrée inattendue : on montre tout, et on la traite comme hors du worktree (pas de « Toujours »).
    let json = '';
    try { json = JSON.stringify(input ?? {}, null, 2) ?? ''; } catch { json = String(input); }
    return { tool: String(name), detail: clip(json, 200), full: full(json), outside: true, why: clip(`Utiliser l’outil ${name}${said ? ` — ${said}` : ''}`, 160) };
  }
}

function request(name, input, cwd, said) {
  const i = input || {};
  const seen = new Map();
  const loc = (p) => { if (!seen.has(p)) seen.set(p, locate(p, cwd)); return seen.get(p); };
  // Dans le worktree : chemin relatif ; dehors : chemin complet, pour que le chef sache exactement où.
  const where = (p) => { const l = loc(p); return !l ? p : l.inside ? l.rel || '.' : l.abs; };
  const outside = (p) => loc(p)?.inside === false;
  const absOf = (p) => (p && cwd ? path.resolve(cwd, String(p)) : String(p || ''));
  const because = (fact) => clip(said ? `${fact} — ${said}` : fact, 160);
  if (String(name).startsWith(CHROME)) {
    return { tool: 'Chrome', detail: chromeAction(name.slice(CHROME.length), i), full: full(JSON.stringify(i, null, 2)), why: because('Agir dans ton navigateur') };
  }
  if (name === `${TEAM}recruter`) {
    const profile = PROFILES[i.profil] || PROFILES.poly;
    const where = i.depot ? `sur ${clip(i.depot, 40)}` : 'dans le worktree de la tâche';
    return {
      tool: 'Recrutement', detail: `${profile} ${where} : ${clip(i.mission, 200)}`,
      full: full(`Dépôt : ${i.depot || '(celui de la tâche)'}\nProfil : ${profile}\nAutonomie : ${AUTONOMIES[i.autonomie] || 'la sienne'}\n\nMission :\n${i.mission ?? ''}`),
      why: because('Recruter un membre pour sa tâche'),
    };
  }
  switch (name) {
    case 'Bash': case 'PowerShell':
      return { tool: 'Commande', detail: clip(i.command, 300), full: full(i.command), why: clip(i.description || (said ? `Lancer cette commande — ${said}` : 'Pas de raison donnée'), 160) };
    case 'Edit': case 'MultiEdit': case 'Write': case 'NotebookEdit': {
      const file = i.file_path || i.notebook_path;
      const edits = name === 'MultiEdit' && Array.isArray(i.edits) ? i.edits : [];
      const all = (name === 'Edit' && !!i.replace_all) || edits.some((e) => e.replace_all);
      const pair = (e) => `--- avant${e.replace_all ? ' (toutes les occurrences)' : ''}\n${e.old_string ?? ''}\n+++ après\n${e.new_string ?? ''}`;
      const body = name === 'Write' ? i.content
        : name === 'Edit' ? pair(i)
          : name === 'MultiEdit' ? edits.map(pair).join('\n\n')
            : i.new_source;
      let why;
      if (name === 'Write') {
        const abs = file && (cwd || path.isAbsolute(String(file))) ? path.resolve(cwd || '', String(file)) : null;
        const there = remote(file) ? null : exists(abs);
        why = there === true ? `Remplacer tout le contenu de ce fichier (${lines(i.content)})`
          : there === false ? `Créer ce fichier (${lines(i.content)})`
            : `Écrire ce fichier (${lines(i.content)}), en remplaçant son contenu s’il existe`;
      } else if (name === 'Edit') {
        why = !String(i.old_string ?? '') ? `Ajouter ${lines(i.new_string)}`
          : !String(i.new_string ?? '') ? `Supprimer ${lines(i.old_string)}`
            : `Remplacer ${lines(i.old_string)} par ${lines(i.new_string)}`;
      } else if (name === 'MultiEdit') why = `${edits.length} modification${edits.length > 1 ? 's' : ''} dans ce fichier`;
      else why = i.edit_mode === 'insert' ? 'Ajouter une cellule au notebook' : i.edit_mode === 'delete' ? 'Supprimer une cellule du notebook' : 'Modifier une cellule du notebook';
      return {
        tool: 'Modification', detail: where(file), full: full(all ? `${ALL}\n\n${body ?? ''}` : body), outside: outside(file),
        why: because(`${why}${all ? ' (toutes les occurrences du fichier)' : ''}`),
      };
    }
    // Les lectures dans le worktree sont acceptées sans demander : une demande vise donc presque toujours l'extérieur.
    case 'Read': {
      const p = i.file_path || '';
      const out = outside(p);
      return { tool: 'Lecture', detail: where(p), full: full(absOf(p)), outside: out, why: because(out ? 'Lire un fichier hors du worktree' : 'Lire ce fichier') };
    }
    case 'Glob': case 'Grep': {
      const p = i.path || '';
      const out = outside(p);
      const pattern = `« ${clip(i.pattern, 120)} »${i.glob ? ` (fichiers ${clip(i.glob, 40)})` : ''}`;
      const at = p ? where(p) : '';
      return {
        tool: 'Recherche', detail: at && at !== '.' ? `${pattern} dans ${at}` : pattern,
        full: full(`${i.pattern ?? ''}${p ? `\ndans ${absOf(p)}` : ''}`), outside: out,
        why: because(out ? 'Chercher hors du worktree' : 'Chercher dans les fichiers'),
      };
    }
    case 'WebFetch':
      return { tool: 'Web', detail: clip(i.url, 200), full: full(i.url), why: clip(i.prompt || 'Lire cette page', 160) };
    case 'WebSearch':
      return { tool: 'Web', detail: clip(i.query, 200), full: full(i.query), why: 'Faire une recherche sur le web' };
    case 'ExitPlanMode':
      return { tool: 'Plan', detail: 'Valider le plan proposé avant de passer à l’action', full: full(i.plan), why: 'Passer à l’action une fois le plan validé' };
    default:
      return { tool: name, detail: clip(JSON.stringify(i), 200), full: full(JSON.stringify(i, null, 2)), why: because(`Utiliser l’outil ${name}`) };
  }
}

// Première vraie phrase d'un texte en Markdown : sans titres, blocs de code, puces ni mise en forme,
// mais sans toucher aux _ et * des identifiants (remise_fidelite, __init__.py).
export function firstLine(text, n = 140) {
  const kept = [];
  let fence = false;
  for (const raw of String(text || '').split('\n')) {
    const l = raw.trim();
    if (/^(```|~~~)/.test(l)) { fence = !fence; continue; }
    if (fence) continue;
    // Citation et puce retirées avant de juger la ligne : « > » ou « - » seuls ne sont pas une phrase.
    const q = l.replace(/^(>\s*)+/, '');
    const s = q.replace(/^([-*+•]|\d+[.)])(\s+|$)/, '').trim();
    // Titres (« # Résumé », « **Résumé** ») et traits de séparation (« --- », « - - - ») ; une phrase entière en gras reste.
    const bold = /^\*\*([^*]+)\*\*:?$/.exec(q);
    if (!s || q.startsWith('#') || /^([-*_])(\s*\1){2,}$/.test(q) || (bold && !/[.!?…]$/.test(bold[1].trim()))) continue;
    kept.push(s);
    if (kept.length === 2) break;
  }
  // « Voici ce que j’ai fait : » annonce la suite : on la colle, sinon on retire les deux-points.
  let line = kept[0] || '';
  if (/:$/.test(line)) line = kept[1] ? `${line} ${kept[1]}` : line.replace(/\s*:$/, '');
  return clip(line.replace(/`/g, '')
    .replace(/\*\*(\S(?:.*?\S)?)\*\*/g, '$1')
    .replace(/(^|[\s(])\*(\S(?:.*?\S)?)\*(?=[\s).,;:!?]|$)/g, '$1$2'), n);
}
