// Accès à git par la ligne de commande : la seule option fiable pour les worktrees (hooks, identifiants, config).
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import fs from 'node:fs/promises';
import { createHash } from 'node:crypto';

// Hors Windows, la commande a son propre groupe de processus : on l'arrête avec tout ce qu'elle a lancé.
// Jamais sous Windows, où « detached » ouvrirait une console.
const OWN_GROUP = process.platform !== 'win32';

// Arrête un processus et tout ce qu'il a lancé. Sous Windows, kill() ne tue que git.exe : ses hooks, ssh ou
// le gestionnaire d'identifiants continueraient de tourner (et pourraient garder un verrou index.lock).
function killTree(child) {
  // Déjà terminé : son pid a pu être donné à un autre processus, on n'y touche pas.
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) return;
  if (process.platform !== 'win32') {
    // SIGTERM d'abord, que git intercepte pour retirer ses verrous (index.lock) ; SIGKILL 2 s plus tard.
    const signal = (sig) => { try { process.kill(-child.pid, sig); } catch { try { child.kill(sig); } catch { /* déjà arrêté */ } } };
    signal('SIGTERM');
    setTimeout(() => signal('SIGKILL'), 2000).unref();
    return;
  }
  const taskkill = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe');
  execFile(taskkill, ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }, (e) => { if (e) child.kill(); });
}

// Lance une commande sans shell (aucun argument n'est interprété), avec une entrée standard facultative.
export function run(cmd, args, { cwd, input, timeout = 30000, env } = {}) {
  return new Promise((resolve, reject) => {
    let timedOut = false;
    let timer = null;
    const child = execFile(cmd, args, { cwd, windowsHide: true, detached: OWN_GROUP, maxBuffer: 16 * 1024 * 1024, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', ...env } }, (err, stdout, stderr) => {
      clearTimeout(timer);
      if (err) {
        const out = String(stderr || '').trim() || String(stdout || '').trim();
        // La sous-commande (push, commit…), pas la valeur d'un « -c clé=valeur » ou d'un « -C dossier ».
        const what = `${path.basename(cmd)} ${args.find((a, i) => !a.startsWith('-') && !['-c', '-C'].includes(args[i - 1])) || ''}`.trim();
        // Des messages qui disent vraiment ce qui s'est passé (délai, dossier disparu, sortie énorme).
        if (err.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') err.message = `${what} : sortie trop volumineuse`;
        else if (timedOut) err.message = `${what} : délai de ${Math.round(timeout / 1000)} s dépassé${out ? `\n${out.split('\n').slice(-8).join('\n')}` : ''}`;
        else if (err.code === 'ENOENT') err.message = cwd && !existsSync(cwd) ? `dossier introuvable : ${cwd}` : `commande introuvable : ${cmd}`;
        else err.message = out || err.message;
        err.stdout = String(stdout || '');
        reject(err);
      } else resolve(String(stdout));
    });
    // Comme execFile, on ferme nos tubes de sortie : un processus lancé par la commande (hook, filtre lfs) qui
    // les garde ouverts empêcherait sinon la commande de se terminer. Pas l'entrée : git y lirait une fin
    // prématurée et continuerait avec une liste tronquée avant d'être arrêté (node la ferme à la sortie).
    const closePipes = () => { child.stdout?.destroy(); child.stderr?.destroy(); };
    // Notre propre minuteur plutôt que l'option timeout d'execFile, pour tuer tout l'arbre de processus.
    if (timeout > 0) timer = setTimeout(() => { timedOut = true; closePipes(); killTree(child); }, timeout);
    // Commande terminée mais tubes encore tenus par un processus qu'elle a lancé : on n'attend pas tout le délai.
    child.on('exit', () => { clearTimeout(timer); timer = setTimeout(closePipes, 2000); });
    if (input !== undefined) { child.stdin.end(input); }
  });
}

export function git(cwd, args, opts = {}) {
  return run('git', args, { cwd, ...opts });
}

// Racine du dépôt qui contient ce dossier (le dépôt principal, même si on pointe un worktree).
export async function repoRoot(dir) {
  const out = await git(dir, ['rev-parse', '--path-format=absolute', '--git-common-dir']);
  const common = path.resolve(out.trim());
  if (path.basename(common) === '.git') return path.dirname(common);
  // Sous-module ou --separate-git-dir : le premier worktree listé est le checkout principal.
  const [main] = await worktrees(dir);
  if (main?.path) return main.path;
  return path.resolve((await git(dir, ['rev-parse', '--show-toplevel'])).trim());
}

export async function hasCommits(repo) {
  try { await git(repo, ['rev-parse', '--verify', 'HEAD']); return true; } catch { return false; }
}

export async function currentBranch(repo) {
  try { return (await git(repo, ['symbolic-ref', '--short', 'HEAD'])).trim(); } catch { return 'HEAD'; }
}

// La branche de base d'un projet : la branche courante du checkout principal, sinon celle par défaut du remote.
export async function defaultBase(repo) {
  const current = await currentBranch(repo);
  if (current !== 'HEAD') return current;
  try { return (await git(repo, ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'])).trim().replace(/^origin\//, ''); } catch { return 'main'; }
}

// « +nom » serait lu comme un push forcé et « -nom » comme une option : refusés en plus des règles de git.
export async function isValidBranchName(name) {
  if (!name || /^[+-]/.test(name)) return false;
  try { await git(process.cwd(), ['check-ref-format', '--branch', name]); return true; } catch { return false; }
}

export async function branchExists(repo, branch) {
  try { await git(repo, ['show-ref', '--verify', '--quiet', `refs/heads/${branch}`]); return true; } catch { return false; }
}

export async function worktrees(repo) {
  const out = await git(repo, ['worktree', 'list', '--porcelain', '-z']);
  const list = [];
  let cur = null;
  for (const field of out.split('\0')) {
    if (!field) { if (cur) list.push(cur); cur = null; continue; }
    const [key, ...rest] = field.split(' ');
    const value = rest.join(' ');
    if (key === 'worktree') cur = { path: path.resolve(value) };
    else if (cur && key === 'branch') cur.branch = value.replace(/^refs\/heads\//, '');
    else if (cur && key === 'HEAD') cur.head = value;
    else if (cur) cur[key] = value || true;
  }
  if (cur) list.push(cur);
  return list;
}

// Les worktrees vivent à côté du dépôt (chemins courts sous Windows) : C:\dev\<repo>.worktrees\<branche>
export function worktreePathFor(repo, branch) {
  const slug = branch.replace(/[\\/]+/g, '-').replace(/[^\w.-]/g, '_');
  return path.join(path.dirname(repo), `${path.basename(repo)}.worktrees`, slug);
}

// Sous Windows et macOS, un chemin ne distingue pas la casse ; ailleurs, fix-Login et fix-login sont deux dossiers.
export function samePath(a, b) {
  const [x, y] = [path.resolve(a), path.resolve(b)];
  return process.platform === 'win32' || process.platform === 'darwin' ? x.toLowerCase() === y.toLowerCase() : x === y;
}

// ---------- Mise à jour de la copie principale ----------

const isAncestor = async (repo, a, b) => { try { await git(repo, ['merge-base', '--is-ancestor', a, b]); return true; } catch { return false; } };
const commitOf = async (repo, ref) => { try { return (await git(repo, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`])).trim() || null; } catch { return null; } };
// Les dernières lignes d'une erreur git, sans identifiants dans les adresses (https://jeton@github.com/…).
const gitError = (e) => String(e?.message || e).split('\n').map((l) => l.trim()).filter(Boolean).slice(-2).join(' ')
  .replace(/([a-z][\w+.-]*:\/\/)[^@/\s]*@/gi, '$1***@');

// Avant de créer une branche : met à jour la copie principale du dépôt depuis son remote, comme un « git pull »
// prudent. git fetch, puis avance rapide seulement : jamais de fusion ni de rebase, et git refuse sans rien toucher
// si un changement non commité serait écrasé. Renvoie le commit dont partira la nouvelle branche (start : à jour,
// même quand la copie principale n'a pas pu avancer) et ce qui a empêché la mise à jour (notes).
// Sans branche suivie sur un remote (dépôt local, HEAD détachée), rien ne change : la branche part de HEAD.
// Deux créations simultanées dans le même dépôt partagent la même mise à jour.
const refreshing = new Map();
export function refreshCheckout(repo) {
  const key = process.platform === 'win32' || process.platform === 'darwin' ? path.resolve(repo).toLowerCase() : path.resolve(repo);
  if (!refreshing.has(key)) {
    const p = updateCheckout(repo).catch((e) => ({ start: 'HEAD', notes: [`copie principale non mise à jour (${gitError(e)})`] }));
    refreshing.set(key, p.finally(() => refreshing.delete(key)));
  }
  return refreshing.get(key);
}

async function updateCheckout(repo) {
  const branch = await currentBranch(repo);
  if (branch === 'HEAD') return { start: 'HEAD', notes: [] };
  let upstream = null;
  try { upstream = (await git(repo, ['rev-parse', '--symbolic-full-name', `${branch}@{u}`])).trim() || null; } catch { upstream = null; }
  if (!upstream) return { start: 'HEAD', notes: [] };
  const label = upstream.replace(/^refs\/(remotes|heads)\//, '');
  const notes = [];
  // Sans argument, git fetch interroge le remote de la branche courante. Hors ligne : on garde la dernière version récupérée.
  try { await git(repo, ['fetch', '--quiet'], { timeout: 60000 }); } catch (e) {
    notes.push(`récupération impossible depuis le remote (${gitError(e)}) : le worktree part de la dernière version connue`);
  }
  const [head, remote] = await Promise.all([commitOf(repo, 'HEAD'), commitOf(repo, upstream)]);
  // À jour, ou en avance (commits locaux pas encore poussés) : rien à récupérer.
  if (!head || !remote || head === remote || (await isAncestor(repo, remote, head))) return { start: head || 'HEAD', notes };
  if (!(await isAncestor(repo, head, remote))) {
    notes.push(`${branch} a divergé de ${label} (commits locaux non poussés) : la copie principale n’a pas été mise à jour et le worktree part de sa version locale`);
    return { start: head, notes };
  }
  // En retard : avance rapide. --no-autostash : les changements non commités ne sont jamais remis par-dessus.
  try {
    await git(repo, ['merge', '--ff-only', '--no-autostash', '--quiet', remote], { timeout: 60000 });
  } catch (e) {
    const dirty = /local changes|would be overwritten|untracked working tree files|commit your changes or stash/i.test(String(e?.message));
    const why = dirty ? 'des changements non commités touchent les fichiers à mettre à jour' : gitError(e);
    notes.push(`copie principale laissée telle quelle (${why}) : le worktree part tout de même de ${label} à jour`);
  }
  // Tout ce qui était commité localement est dans remote : la nouvelle branche part du code à jour dans tous les cas.
  return { start: remote, notes };
}

// update : une nouvelle branche part de la copie principale mise à jour depuis son remote (voir refreshCheckout).
// localConfig : le nouveau worktree reçoit la configuration locale de la copie principale (voir copyLocalConfig).
// onNote reçoit ce qui a empêché cette mise à jour ou cette copie ; le worktree est créé quand même.
export async function addWorktree(repo, branch, { update = true, localConfig = true, onNote } = {}) {
  const target = worktreePathFor(repo, branch);
  await fs.mkdir(path.dirname(target), { recursive: true });
  const list = await worktrees(repo);
  const known = list.find((w) => samePath(w.path, target));
  // Le poste d'une autre branche (un autre membre, même si son dossier a disparu) : on n'y touche jamais.
  if (known && known.branch !== branch) {
    throw new Error(`Le dossier ${target} est déjà un worktree sur une autre branche (${known.branch || 'détachée'}).`);
  }
  // Poste déjà existant (membre libéré, la branche a été gardée) : on le réutilise.
  if (known && !known.prunable && existsSync(known.path)) return target;
  // Le dossier doit être absent ou vide (reste d'une suppression que Windows n'a pas pu finir) : sinon on n'y touche pas.
  const entries = await fs.readdir(target).catch((e) => (e.code === 'ENOENT' ? [] : null));
  if (!entries || entries.length) {
    throw new Error(`Le dossier ${target} existe déjà et n’est pas un worktree de ce dépôt. Choisis un autre nom de branche.`);
  }
  // -f passe outre le refus de git d'extraire une branche déjà extraite ailleurs : on le vérifie nous-mêmes.
  const other = list.find((w) => w !== known && w.branch === branch);
  if (other) throw new Error(`La branche ${branch} est déjà utilisée par un autre worktree (${other.path}).`);
  // Dossier supprimé ou vidé : git connaît encore l'ancien poste. « add -f » ne reprend que cette entrée-là
  // (un « prune » oublierait aussi les postes des autres membres dont le dossier manque pour l'instant).
  const force = known ? ['-f'] : [];
  if (await branchExists(repo, branch)) await git(repo, ['worktree', 'add', ...force, target, branch]);
  else {
    const { start, notes } = update ? await refreshCheckout(repo) : { start: 'HEAD', notes: [] };
    for (const n of notes) onNote?.(n);
    // Un commit plutôt qu'un nom de branche distante : la nouvelle branche ne suit pas origin/main.
    await git(repo, ['worktree', 'add', ...force, '-b', branch, target, start]);
  }
  if (localConfig) await copyLocalConfig(repo, target, { onNote });
  return target;
}

// ---------- Configuration locale ----------

// Réglages propres au poste du chef (identifiants de base, clés d'API, URL locales) : hors du dépôt, ou modifiés
// sans jamais être commités. Un worktree tout neuf ne les a pas : ils sont recopiés depuis la copie principale.
export const LOCAL_CONFIG_FILES = ['.env.local', 'application.properties'];
const isLocalConfig = (rel) => LOCAL_CONFIG_FILES.some((n) => sameName(path.posix.basename(rel), n));
const WALK_MAX_DEPTH = 10;
const WALK_MAX_DIRS = 20000;

// Les fichiers de configuration locale d'un dossier (chemins relatifs, avec des /). Parcours du disque plutôt que
// git ls-files : git descendrait dans node_modules (une minute pour un projet pnpm), et ne verrait pas toujours un
// fichier suivi modifié tant que son index n'est pas rafraîchi. Les caches (node_modules, target/classes d'un module
// Maven…), .git et les liens (jonctions) ne sont pas parcourus.
async function findLocalConfig(root) {
  const found = [];
  let dirs = 0;
  const walk = async (rel, depth) => {
    if (++dirs > WALK_MAX_DIRS) return;
    const entries = await fs.readdir(path.join(root, rel), { withFileTypes: true }).catch(() => []);
    for (const e of entries) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isFile()) { if (isLocalConfig(r)) found.push(r); }
      else if (e.isDirectory() && depth < WALK_MAX_DEPTH && e.name !== '.git' && !CACHES.test(`${e.name}/`)) await walk(r, depth + 1);
    }
  };
  await walk('', 0);
  return found;
}

async function sameContent(a, b) {
  const [x, y] = await Promise.all([fs.readFile(a).catch(() => null), fs.readFile(b).catch(() => null)]);
  return !!x && !!y && x.equals(y);
}

const isIgnored = async (dir, rel) => { try { await git(dir, ['check-ignore', '-q', '--', rel]); return true; } catch { return false; } };

// Copie dans un worktree tout juste créé les .env.local et application.properties de la copie principale, à
// n'importe quelle profondeur (hors caches : target/classes…) :
// - non suivis par git : copiés s'ils manquent, et seulement si git les ignore aussi dans le worktree (sinon ils
//   finiraient dans un commit) ;
// - suivis et différents dans la copie principale : la version locale remplace celle de la branche et le fichier est
//   marqué skip-worktree dans le worktree : git status ne le montre pas, il ne part jamais dans un commit.
// Renvoie les chemins copiés. Ne lève jamais d'exception : ce qui n'a pas pu être copié est dit à onNote.
export async function copyLocalConfig(repo, worktreePath, { onNote } = {}) {
  const copied = [];
  const rels = await findLocalConfig(repo);
  if (!rels.length) return copied;
  const tracked = new Set((await git(worktreePath, ['--literal-pathspecs', 'ls-files', '-z', '--', ...rels]).catch(() => '')).split('\0').filter(Boolean));
  const notIgnored = [], branchOwn = [], failed = [];
  for (const rel of rels) {
    const src = path.join(repo, rel);
    const dest = path.join(worktreePath, rel);
    if (!(await fs.stat(src).catch(() => null))?.isFile()) continue; // supprimé dans la copie principale
    try {
      if (tracked.has(rel)) {
        if (await sameContent(src, dest)) continue;
        // Une branche reprise qui a sa propre version du fichier : on ne la masque pas sous celle du poste.
        const blob = (dir) => git(dir, ['rev-parse', '--verify', '--quiet', `HEAD:${rel}`]).then((o) => o.trim(), () => null);
        const [mine, theirs] = await Promise.all([blob(repo), blob(worktreePath)]);
        if (!mine || mine !== theirs) { branchOwn.push(rel); continue; }
        // Marqué avant la copie : à aucun moment la version locale n'est visible (ni commitable) dans le worktree.
        await git(worktreePath, ['--literal-pathspecs', 'update-index', '--skip-worktree', '--', rel]);
        try { await fs.copyFile(src, dest); } catch (e) {
          await git(worktreePath, ['--literal-pathspecs', 'update-index', '--no-skip-worktree', '--', rel]).catch(() => {});
          throw e;
        }
      } else {
        if (existsSync(dest)) continue; // jamais écrasé
        if (!(await isIgnored(worktreePath, rel))) { notIgnored.push(rel); continue; }
        await fs.mkdir(path.dirname(dest), { recursive: true });
        await fs.copyFile(src, dest, fs.constants.COPYFILE_EXCL);
      }
      copied.push(rel);
    } catch (e) { failed.push(`${rel} (${e.code || gitError(e)})`); }
  }
  if (notIgnored.length) onNote?.(`${notIgnored.join(', ')} non copié${notIgnored.length > 1 ? 's' : ''} : git ne l’ignore pas dans ce dépôt, il partirait dans un commit`);
  if (branchOwn.length) onNote?.(`${branchOwn.join(', ')} non copié${branchOwn.length > 1 ? 's' : ''} : la branche en a sa propre version, gardée telle quelle`);
  if (failed.length) onNote?.(`configuration locale non copiée : ${failed.join(', ')}`);
  return copied;
}

// Fichiers ignorés d'un worktree qui ne sont que la copie, inchangée, de la configuration locale de la copie
// principale : rien ne serait perdu en les supprimant.
async function withoutLocalConfigCopies(repo, worktreePath, list) {
  const keep = await Promise.all(list.map(async (rel) => !(isLocalConfig(rel) && (await sameContent(path.join(repo, rel), path.join(worktreePath, rel))))));
  return list.filter((_, i) => keep[i]);
}

// ---------- Fin d'un poste ----------

// Dossier où le bureau crée les worktrees de ce dépôt.
export function worktreesFolder(repo) {
  return path.join(path.dirname(repo), `${path.basename(repo)}.worktrees`);
}

// Le chemin est-il dans ce dossier (et pas le dossier lui-même) ?
export function isInside(folder, p) {
  const rel = path.relative(path.resolve(folder), path.resolve(p));
  const r = process.platform === 'win32' || process.platform === 'darwin' ? rel.toLowerCase() : rel;
  return !!r && !r.startsWith('..') && !path.isAbsolute(r);
}

const count = async (cwd, args) => { try { return Number((await git(cwd, args)).trim()) || 0; } catch { return null; } };
// Dossiers ignorés qui se régénèrent (dépendances, compilation, caches) : leur perte n'est pas signalée.
const CACHES = /^(node_modules|dist|build|out|target|coverage|\.cache|\.next|\.nuxt|\.turbo|\.parcel-cache|\.venv|venv|__pycache__|\.pytest_cache|\.gradle|bin|obj)(\/|$)|(^|\/)(node_modules|__pycache__)(\/|$)|\.pyc$/;
const sameName = (x, y) => (process.platform === 'win32' || process.platform === 'darwin' ? String(x).toLowerCase() === String(y).toLowerCase() : x === y);

// Ce qu'une suppression perdrait, à montrer au chef avant toute suppression :
// - files : changements non commités (null = illisible) ; ignored / ignoredSample : fichiers ignorés par git hors caches (.env…) ;
// - strayCommits : commits que seule la HEAD (détachée) du worktree retient, sur aucune branche, aucun remote, aucun tag ;
// - unpushed : commits de la branche ni sur un remote ni sur la base ; canDeleteBranch : la branche ne contient rien d'unique ;
// - isBase : branche de base du projet (jamais supprimée) ; locked : worktree verrouillé ; submodules : contient des sous-modules ;
// - changesKey : empreinte de ce qu'une suppression ferait perdre (chaque changement non commité avec sa taille et sa date,
//   fichiers ignorés, commits hors branche). Le chef qui accepte de perdre ces changements renvoie l'empreinte qu'il a vue :
//   si elle a changé entre-temps, rien n'est supprimé.
export async function worktreeState(repo, { worktreePath, branch, base }) {
  const exists = existsSync(worktreePath);
  const entry = (await worktrees(repo).catch(() => [])).find((w) => samePath(w.path, worktreePath));
  const locked = !!entry?.locked;
  let files = 0, ignored = 0, ignoredSample = [], ignoredList = [], submodules = false, changed = [];
  if (exists) {
    try {
      const parts = (await git(worktreePath, ['status', '--porcelain=v1', '-z', '--untracked-files=all', '--ignore-submodules=none'])).split('\0');
      files = 0;
      for (let i = 0; i < parts.length; i++) {
        if (!parts[i]) continue;
        files++;
        changed.push(parts[i]);
        if (/^[RC]/.test(parts[i])) i++; // l'ancien nom d'un renommage suit
      }
    } catch { files = null; changed = []; } // état illisible : traité comme « à risque »
    try {
      const out = (await git(worktreePath, ['status', '--porcelain=v1', '-z', '--ignored=matching', '--untracked-files=normal'])).split('\0');
      ignoredList = out.filter((e) => e.startsWith('!! ')).map((e) => e.slice(3)).filter((p) => !CACHES.test(p.replace(/\\/g, '/')));
      ignoredList = await withoutLocalConfigCopies(repo, worktreePath, ignoredList);
      ignored = ignoredList.length;
      ignoredSample = ignoredList.slice(0, 5);
    } catch { ignored = null; }
    submodules = existsSync(path.join(worktreePath, '.gitmodules'));
  }
  // Commits retenus par la seule HEAD du worktree (HEAD détachée) : ils disparaîtraient avec lui.
  const strayCommits = entry?.detached && entry.head ? await count(repo, ['rev-list', '--count', entry.head, '--not', '--branches', '--remotes', '--tags']) : 0;
  const isBase = !!branch && !!base && sameName(branch, base);
  const changesKey = await changesFingerprint(worktreePath, { exists, files, changed, ignored, ignoredList, strayCommits, submodules });
  const common = { exists, files, ignored, ignoredSample, submodules, strayCommits, locked, isBase, changesKey };
  if (!branch || !(await branchExists(repo, branch))) {
    return { ...common, branchExists: false, unpushed: 0, upstream: null, merged: false, canDeleteBranch: false };
  }
  const ref = `refs/heads/${branch}`;
  let upstream = null;
  // « branche@{u} » : git refuse la forme refs/heads/…@{u} (« no such branch »).
  try { upstream = (await git(repo, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', `${branch}@{u}`])).trim() || null; } catch { upstream = null; }
  const bases = [];
  if (base && !isBase && (await branchExists(repo, base))) bases.push(`refs/heads/${base}`);
  const unpushed = await count(repo, ['rev-list', '--count', ref, '--not', '--remotes', ...bases]);
  let merged = false;
  if (bases.length) { try { await git(repo, ['merge-base', '--is-ancestor', ref, bases[0]]); merged = true; } catch { merged = false; } }
  return { ...common, branchExists: true, unpushed, upstream, merged, canDeleteBranch: !isBase && unpushed === 0 };
}

// Empreinte de ce qu'une suppression ferait perdre. Un changement non commité compte avec sa taille et sa date de
// modification (un fichier réécrit change l'empreinte). Au-delà de MAX_STATS fichiers, seuls leurs noms comptent.
const MAX_STATS = 500;
async function changesFingerprint(dir, { exists, files, changed, ignored, ignoredList, strayCommits, submodules }) {
  const stats = await Promise.all(changed.slice(0, MAX_STATS).map(async (e) => {
    const st = await fs.stat(path.join(dir, e.slice(3))).catch(() => null);
    return st ? `${st.size}:${Math.round(st.mtimeMs)}` : '-';
  }));
  const h = createHash('sha1');
  h.update(JSON.stringify([exists, files, changed, stats, ignored, ignoredList, strayCommits, submodules]));
  return h.digest('hex').slice(0, 20);
}

// Supprime un worktree sans jamais laisser git effacer le dossier lui-même : git suit les liens de dossier
// (jonctions Windows, npm link…) et viderait leur cible. Le dossier est d'abord renommé (ce qui échoue sans rien
// supprimer s'il est ouvert ailleurs), git n'oublie que l'inscription du worktree, puis Node efface le dossier
// renommé en supprimant les liens sans les suivre. L'appelant a vérifié qu'il n'y a rien à perdre (ou le chef l'a accepté).
export async function removeWorktree(repo, worktreePath) {
  const known = (await worktrees(repo)).find((w) => samePath(w.path, worktreePath));
  if (!known) {
    if (existsSync(worktreePath)) throw new Error(`${worktreePath} n’est pas un worktree de ce dépôt.`);
    return { removed: false, leftover: null };
  }
  if (known.locked) throw new Error(`Le worktree ${known.path} est verrouillé (git worktree lock) : déverrouille-le d’abord.`);
  if (!existsSync(known.path)) {
    await git(repo, ['worktree', 'remove', '--force', known.path]);
    return { removed: true, leftover: null };
  }
  const tmp = `${known.path}.suppression-${process.pid}-${Date.now()}`;
  for (let i = 0; ; i++) {
    try { await fs.rename(known.path, tmp); break; } catch (e) {
      if (!['EPERM', 'EBUSY', 'EACCES', 'ENOTEMPTY'].includes(e.code) || i >= 4) {
        throw new Error(`Le dossier ${known.path} n’a pas pu être supprimé (${e.code || e.message}) : il est sans doute encore ouvert ailleurs (VS Code, un terminal…). Ferme-le, puis réessaie.`);
      }
      await new Promise((r) => setTimeout(r, 600 * (i + 1)));
    }
  }
  try {
    await git(repo, ['worktree', 'remove', '--force', known.path]);
  } catch (e) {
    await fs.rename(tmp, known.path).catch(() => {});
    throw e;
  }
  try {
    await fs.rm(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 600 });
    return { removed: true, leftover: null };
  } catch {
    return { removed: true, leftover: tmp };
  }
}

// Supprime la branche locale. L'appelant a vérifié qu'elle ne contient rien d'unique (ou le chef l'a accepté).
export async function deleteBranch(repo, branch) {
  if (!(await isValidBranchName(branch))) throw new Error(`Nom de branche inattendu : ${branch}`);
  await git(repo, ['branch', '-D', branch]);
}

export async function trackedFiles(dir, limit = 40) {
  try {
    const out = await git(dir, ['ls-files', '-z']);
    return out.split('\0').filter(Boolean).slice(0, limit);
  } catch { return []; }
}
