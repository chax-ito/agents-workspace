// Lecture du travail d'un poste pour la visionneuse du Bureau : fichiers changés, commits de la tâche un par un,
// diff d'un fichier, contenu entier d'un fichier, liste des fichiers du projet. Lecture seule : aucune commande ne
// modifie le dépôt ni l'index.
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { git } from './git.js';

const MAX_DIFF = 512 * 1024; // au-delà, le diff d'un fichier est coupé
const MAX_CONTENT = 512 * 1024; // contenu d'un fichier affiché au plus
const MAX_LIST = 5000; // fichiers listés au plus
const COUNT_LINES_UNDER = 1024 * 1024; // les lignes d'un nouveau fichier ne sont comptées qu'en dessous de cette taille
const STATUS = { A: 'ajouté', M: 'modifié', D: 'supprimé', R: 'renommé', C: 'copié', T: 'modifié' };
const quiet = (p) => p.catch(() => null);
const Q = ['-c', 'core.quotePath=false'];

// Chemin relatif à l'intérieur du worktree (jamais absolu, jamais au-dessus, jamais à travers un lien qui en sort).
export async function safePath(dir, file) {
  const rel = String(file || '').replace(/\\/g, '/');
  if (!rel || rel.includes('\0') || path.isAbsolute(rel) || /^[a-z]:/i.test(rel) || rel.split('/').includes('..')) throw new Error('Chemin de fichier refusé.');
  const root = path.resolve(dir);
  const full = path.resolve(root, rel);
  if (full !== root && !full.startsWith(root + path.sep)) throw new Error('Chemin de fichier refusé.');
  const real = await quiet(fs.realpath(full));
  const realRoot = await quiet(fs.realpath(root));
  if (real && realRoot && real !== realRoot && !real.startsWith(realRoot + path.sep)) throw new Error('Ce fichier pointe hors du worktree : il ne s’affiche pas ici.');
  return { rel, full };
}

// Les références de la branche de base qui existent : la locale et celle d'origin. Les deux comptent : la locale
// est souvent en retard, et une branche rebasée ou mise à jour sur origin/<base> ne doit pas faire passer les
// commits de la base pour du travail de la tâche.
async function baseRefs(dir, base) {
  const wanted = [`refs/heads/${base}`, `refs/remotes/origin/${base}`];
  const out = await quiet(git(dir, ['for-each-ref', '--format=%(refname)', ...wanted]));
  // for-each-ref garde aussi refs/heads/<base>/… : seules les références exactes comptent.
  const found = new Set(String(out || '').split('\n').map((l) => l.trim()));
  return wanted.filter((r) => found.has(r));
}

// Point de départ de la comparaison : le début du travail de la branche (le dernier ancêtre commun avec la base,
// locale ou d'origin, la plus avancée des deux) pour « tout son travail », HEAD pour « non commité ». Gardé quelques
// secondes : la visionneuse enchaîne les lectures, et chaque lancement de git coûte sous Windows.
const refCache = new Map();
const REF_TTL = 3000;
async function fromRef(dir, { base, scope }) {
  if (scope !== 'branch') return { from: 'HEAD', baseFound: true, refs: [] };
  const key = `${dir}|${base}`;
  const hit = refCache.get(key);
  if (hit && Date.now() - hit.at < REF_TTL) return hit.value;
  const refs = await baseRefs(dir, base);
  // merge-base A B C : l'ancêtre commun de A et d'une fusion imaginaire de B et C, donc le plus récent possible.
  const mb = refs.length ? (await quiet(git(dir, ['merge-base', 'HEAD', ...refs])))?.trim() || null : null;
  // Sans base : 'missing' (ni locale, ni sur origin), 'unrelated' (aucun ancêtre commun avec la branche).
  const value = mb ? { from: mb, baseFound: true, refs } : { from: 'HEAD', baseFound: false, refs: [], issue: refs.length ? 'unrelated' : 'missing' };
  refCache.set(key, { at: Date.now(), value });
  if (refCache.size > 50) refCache.delete(refCache.keys().next().value);
  return value;
}

// git diff --name-status -z : « M\0chemin », ou « R100\0ancien\0nouveau ».
function parseNameStatus(out) {
  const files = [];
  const parts = String(out || '').split('\0');
  for (let i = 0; i < parts.length; i++) {
    const code = parts[i];
    if (!code) continue;
    const k = code[0];
    if (k === 'R' || k === 'C') files.push({ status: STATUS[k], code: k, orig: parts[++i], path: parts[++i] });
    else files.push({ status: STATUS[k] || 'modifié', code: STATUS[k] ? k : 'M', path: parts[++i] });
  }
  return files.filter((f) => f.path);
}

// git diff --numstat -z : « ajouts\tsuppressions\tchemin », ou pour un renommage « ajouts\tsuppressions\t » puis les deux chemins.
function parseNumstat(out) {
  const stats = new Map();
  const parts = String(out || '').split('\0');
  for (let i = 0; i < parts.length; i++) {
    const m = /^(-|\d+)\t(-|\d+)\t([\s\S]*)$/.exec(parts[i]);
    if (!m) continue;
    let file = m[3];
    if (!file) { i += 2; file = parts[i]; }
    if (file) stats.set(file, { add: m[1] === '-' ? null : Number(m[1]), del: m[2] === '-' ? null : Number(m[2]), binary: m[1] === '-' });
  }
  return stats;
}

const isBinary = (buf) => buf.subarray(0, 8000).includes(0);

async function lineCount(full) {
  const st = await quiet(fs.stat(full));
  if (!st?.isFile() || st.size > COUNT_LINES_UNDER) return { add: null, binary: false };
  const buf = await quiet(fs.readFile(full));
  if (!buf) return { add: null, binary: false };
  if (isBinary(buf)) return { add: null, binary: true };
  const text = buf.toString('utf8');
  return { add: text ? text.split('\n').length - (text.endsWith('\n') ? 1 : 0) : 0, binary: false };
}

// Fichiers changés, avec leurs ajouts et suppressions, et le nombre de commits de la branche (pour « tout son
// travail »). scope : 'branch' (depuis la branche de base, commits compris) ou 'local' (non commité).
export async function changes(dir, { base = 'main', scope = 'branch' } = {}) {
  const { from, baseFound, refs, issue } = await fromRef(dir, { base, scope });
  const [nameStatus, numstat, untracked, head, count] = await Promise.all([
    git(dir, [...Q, 'diff', from, '--name-status', '-z', '-M']),
    git(dir, [...Q, 'diff', from, '--numstat', '-z', '-M']),
    git(dir, [...Q, 'ls-files', '--others', '--exclude-standard', '-z']),
    quiet(git(dir, ['rev-parse', '--abbrev-ref', 'HEAD'])),
    scope === 'branch' && refs.length ? quiet(git(dir, ['rev-list', '--count', 'HEAD', '--not', ...refs])) : null,
  ]);
  const stats = parseNumstat(numstat);
  const files = parseNameStatus(nameStatus).map((f) => ({ ...f, ...(stats.get(f.path) || {}) }));
  const fresh = String(untracked || '').split('\0').filter(Boolean).slice(0, MAX_LIST);
  const counted = await Promise.all(fresh.slice(0, 300).map((p) => lineCount(path.join(dir, p))));
  fresh.forEach((p, i) => files.push({ path: p, status: 'nouveau', code: 'N', untracked: true, add: counted[i]?.add ?? null, del: 0, binary: !!counted[i]?.binary }));
  files.sort((x, y) => x.path.localeCompare(y.path));
  return { scope, base, baseFound, baseIssue: baseFound ? null : issue || null, head: head ? head.trim() : null, files: files.slice(0, MAX_LIST), truncated: files.length > MAX_LIST, commitCount: count === null ? 0 : Number(count.trim()) || 0 };
}

// Les branches qui ont l'air d'une base, quand celle du projet est introuvable : celle par défaut d'origin, puis les
// noms habituels présents en local ou sur origin (trois au plus).
export async function baseCandidates(dir) {
  const [out, head] = await Promise.all([
    quiet(git(dir, ['for-each-ref', '--format=%(refname)', 'refs/heads', 'refs/remotes/origin'])),
    quiet(git(dir, ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'])),
  ]);
  const names = new Set(String(out || '').split('\n').map((l) => l.trim().replace(/^refs\/heads\//, '').replace(/^refs\/remotes\/origin\//, '')).filter((n) => n && n !== 'HEAD'));
  const first = String(head || '').trim().replace(/^origin\//, '');
  return [...new Set([first, 'main', 'master', 'develop', 'dev', 'trunk'])].filter((n) => n && names.has(n)).slice(0, 3);
}

// Tout le travail de la branche en un seul diff texte, pour le relecteur : depuis le début du travail de la branche
// (ou depuis le commit since, une relecture précédente) jusqu'à l'état actuel du worktree, non commité compris.
// paths : seulement ces fichiers. Les fichiers non suivis n'y sont pas : voir untrackedPatch. Lecture seule.
export async function fullDiff(dir, { base = 'main', since = null, paths = null } = {}) {
  let from;
  if (since) {
    if (!/^[0-9a-f]{7,64}$/i.test(String(since))) throw new Error('Commit de départ invalide.');
    from = since;
  } else from = (await fromRef(dir, { base, scope: 'branch' })).from;
  if (paths && !paths.length) return '';
  // :(literal) : un nom de fichier n'est jamais lu comme un motif.
  return git(dir, [...Q, 'diff', '-M', '--no-color', '--no-ext-diff', from, ...(paths ? ['--', ...paths.map((p) => `:(literal)${p}`)] : [])]);
}

// Fichiers qui ressemblent à des secrets : leur contenu n'est jamais recopié pour le relecteur (il est prévenu de
// vérifier qu'ils ne seront pas commités). Les modèles (.env.example…) restent lisibles.
const SECRET = /(^|\/)(\.env(\.[^/]+)?|\.npmrc|\.pypirc|\.netrc|id_(rsa|dsa|ecdsa|ed25519)|[^/]+\.(pem|key|p12|pfx|jks|keystore))$/i;
const SECRET_OK = /\.(example|sample|template|dist)$/i;
export const looksSecret = (p) => SECRET.test(p) && !SECRET_OK.test(p);
const UNTRACKED_BUDGET = 700 * 1024; // au-delà, le contenu des fichiers suivants n'est plus recopié

// Les fichiers nouveaux, jamais ajoutés à git, au format d'un diff (« new file ») : à ajouter au diff du relecteur pour
// qu'il les lise comme le reste. Un lien symbolique n'est pas suivi, un binaire est signalé, un secret n'est pas
// recopié. paths : seulement ces fichiers ; unchanged(chemin, empreinte) : vrai pour en omettre un (inchangé depuis la
// relecture précédente). Rend aussi l'empreinte du contenu de chaque fichier lu.
export async function untrackedPatch(dir, { paths = null, unchanged = null, budget = UNTRACKED_BUDGET } = {}) {
  const out = await git(dir, [...Q, 'ls-files', '--others', '--exclude-standard', '-z']);
  let list = [...new Set(out.split('\0').filter(Boolean))].sort((x, y) => x.localeCompare(y));
  if (paths) { const want = new Set(paths); list = list.filter((p) => want.has(p)); }
  const chunks = [];
  const hashes = {};
  let size = 0, count = 0;
  for (const rel of list.slice(0, MAX_LIST)) {
    const full = path.join(dir, rel);
    const st = await quiet(fs.lstat(full));
    if (!st) continue;
    const head = `diff --git a/${rel} b/${rel}\nnew file mode ${st.isSymbolicLink() ? '120000' : '100644'}\n`;
    const note = (text) => { chunks.push(`${head}[${text}]\n`); count++; };
    if (st.isSymbolicLink()) { note(`lien symbolique vers ${(await quiet(fs.readlink(full))) ?? '?'} : non suivi`); continue; }
    if (!st.isFile()) continue;
    if (looksSecret(rel)) { note(`contenu non recopié : ce fichier ressemble à un secret. Vérifie qu’il ne sera pas commité (est-il ignoré par git ?), sans recopier son contenu`); continue; }
    if (st.size > MAX_DIFF || size > budget) { note(`contenu non recopié (${st.size > MAX_DIFF ? 'fichier trop gros' : 'diff déjà trop long'}) : lis-le directement dans le worktree`); continue; }
    const buf = await quiet(fs.readFile(full));
    if (!buf) continue;
    const hash = createHash('sha1').update(buf).digest('hex').slice(0, 16);
    hashes[rel] = hash;
    if (unchanged?.(rel, hash)) continue;
    let chunk;
    if (isBinary(buf)) chunk = `${head}Binary files /dev/null and b/${rel} differ\n`;
    else if (!buf.length) chunk = head;
    else {
      const text = buf.toString('utf8');
      const lines = text.split('\n');
      if (text.endsWith('\n')) lines.pop();
      chunk = `${head}--- /dev/null\n+++ b/${rel}\n@@ -0,0 +1,${lines.length} @@\n${lines.map((l) => `+${l}`).join('\n')}\n${text.endsWith('\n') ? '' : '\\ No newline at end of file\n'}`;
    }
    size += chunk.length;
    chunks.push(chunk);
    count++;
  }
  return { text: chunks.join(''), hashes, count };
}

// ---------- Commit par commit ----------

const MAX_COMMITS = 200; // commits listés au plus (les plus récents)
const SHA = /^[0-9a-f]{7,64}$/i;
const SEP = '\x1f', REC = '\x1e';

// Un commit désigné par l'interface : un identifiant hexadécimal (jamais une option ni une expression), qui doit
// exister dans le dépôt. Rend son identifiant complet.
async function commitId(dir, commit) {
  const c = String(commit || '');
  if (!SHA.test(c)) throw new Error('Commit refusé.');
  const full = (await quiet(git(dir, ['rev-parse', '--verify', '--quiet', `${c}^{commit}`])))?.trim();
  if (!full) throw new Error('Ce commit n’existe plus (branche réécrite ?) : actualise la liste.');
  return full;
}

// Les commits de la tâche : ceux de la branche qui ne sont ni dans la base locale ni dans celle d'origin, du plus
// ancien au plus récent, avec leurs ajouts et suppressions. Une fusion est signalée (merge).
export async function commits(dir, { base = 'main' } = {}) {
  const { baseFound, refs } = await fromRef(dir, { base, scope: 'branch' });
  if (!baseFound) return { base, baseFound, commits: [], truncated: false };
  const fmt = `${REC}%H${SEP}%h${SEP}%P${SEP}%ct${SEP}%an${SEP}%s`;
  const out = await git(dir, [...Q, 'log', `-n${MAX_COMMITS + 1}`, `--format=${fmt}`, '--numstat', 'HEAD', '--not', ...refs]);
  const list = out.split(REC).filter((r) => r.trim()).map((rec) => {
    const [line, ...stat] = rec.split('\n');
    const [sha, hash, parents, ct, author, subject] = line.split(SEP);
    let add = 0, del = 0, files = 0, binary = false;
    for (const l of stat) {
      const m = /^(-|\d+)\t(-|\d+)\t/.exec(l);
      if (!m) continue;
      files++;
      if (m[1] === '-') binary = true;
      else { add += Number(m[1]); del += Number(m[2]); }
    }
    const merge = String(parents || '').trim().split(' ').filter(Boolean).length > 1;
    return { sha, hash, time: Number(ct) * 1000 || null, author, subject, merge, files, add, del, binary };
  });
  const truncated = list.length > MAX_COMMITS;
  return { base, baseFound, commits: list.slice(0, MAX_COMMITS).reverse(), truncated };
}

// Arguments communs pour montrer un commit : son diff avec son parent (ou tout son contenu pour le premier commit
// du dépôt). Pour une fusion, seulement ce qui a été retouché à la main en fusionnant (conflits résolus…) : les
// changements fusionnés sont dans leurs propres commits. --remerge-diff ne change rien aux autres commits ; il refait
// la fusion dans un dossier d'objets temporaire que git supprime aussitôt (ni branche, ni index, ni fichier touché).
const showArgs = (full) => ['show', '--format=', '-M', '--no-color', '--no-ext-diff', '--remerge-diff', full];

// Les fichiers d'un commit, avec ses ajouts et suppressions, et son message complet.
export async function commitChanges(dir, commit) {
  const full = await commitId(dir, commit);
  const [info, nameStatus, numstat] = await Promise.all([
    git(dir, [...Q, 'show', '-s', `--format=%H${SEP}%h${SEP}%P${SEP}%ct${SEP}%an${SEP}%s${SEP}%b`, full]),
    git(dir, [...Q, ...showArgs(full), '--name-status', '-z']),
    git(dir, [...Q, ...showArgs(full), '--numstat', '-z']),
  ]);
  const [sha, hash, parents, ct, author, subject, ...rest] = info.split(SEP);
  const merge = parents.trim().split(' ').filter(Boolean).length > 1;
  const stats = parseNumstat(numstat);
  const files = parseNameStatus(nameStatus).map((f) => ({ ...f, ...(stats.get(f.path) || {}) }));
  files.sort((x, y) => x.path.localeCompare(y.path));
  return {
    scope: 'commit',
    commit: { sha, hash, time: Number(ct) * 1000 || null, author, subject, body: rest.join(SEP).trim(), merge },
    files: files.slice(0, MAX_LIST), truncated: files.length > MAX_LIST,
  };
}

// Un fichier dans un commit : son diff (mode 'diff'), ou son contenu entier à ce commit (mode 'file' ; un fichier
// supprimé par le commit se lit dans sa version d'avant).
export async function commitFile(dir, file, commit, { mode = 'diff', orig = null } = {}) {
  const full = await commitId(dir, commit);
  const { rel } = await safePath(dir, file);
  const old = orig ? (await safePath(dir, orig)).rel : null;
  if (mode === 'diff') {
    const out = await git(dir, [...Q, ...showArgs(full), '--', ...(old ? [old] : []), rel]);
    if (/^Binary files /m.test(out)) return { path: rel, mode, binary: true };
    return { path: rel, mode, diff: out.length > MAX_DIFF ? out.slice(0, MAX_DIFF) : out, truncated: out.length > MAX_DIFF };
  }
  let out = await quiet(git(dir, [...Q, 'show', `${full}:${rel}`]));
  let deleted = false;
  if (out === null) {
    out = await quiet(git(dir, [...Q, 'show', `${full}^:${old || rel}`]));
    deleted = true;
    if (out === null) throw new Error('Ce fichier n’existe pas dans ce commit.');
  }
  const buf = Buffer.from(out);
  if (isBinary(buf)) return { path: rel, mode, binary: true };
  return { path: rel, mode, content: buf.subarray(0, MAX_CONTENT).toString('utf8'), truncated: buf.length > MAX_CONTENT, deleted };
}

// Un fichier : son diff (mode 'diff') ou son contenu entier (mode 'file'), à l'état du worktree. Un fichier supprimé
// se lit à l'état d'avant. orig : ancien chemin d'un fichier renommé ; untracked : la liste l'a vu nouveau (pas de
// vérification de plus).
export async function fileView(dir, file, { base = 'main', scope = 'branch', mode = 'diff', orig = null, untracked = false } = {}) {
  const { rel, full } = await safePath(dir, file);
  const old = orig ? (await safePath(dir, orig)).rel : null;
  const st = await quiet(fs.stat(full));
  const exists = !!st?.isFile();
  if (mode === 'diff') {
    const [trackedOut, { from }] = await Promise.all([
      untracked || !exists ? null : quiet(git(dir, [...Q, 'ls-files', '--error-unmatch', '--', rel])),
      fromRef(dir, { base, scope }),
    ]);
    if (exists && (untracked || !trackedOut)) {
      // Nouveau fichier jamais ajouté à git : tout son contenu est un ajout.
      const buf = await fs.readFile(full);
      if (isBinary(buf)) return { path: rel, mode, binary: true };
      const text = buf.subarray(0, MAX_DIFF).toString('utf8');
      const lines = text.split('\n');
      if (text.endsWith('\n')) lines.pop();
      return { path: rel, mode, diff: `@@ -0,0 +1,${lines.length} @@\n${lines.map((l) => `+${l}`).join('\n')}`, truncated: buf.length > MAX_DIFF, isNew: true };
    }
    const out = await git(dir, [...Q, 'diff', from, '-M', '--no-color', '--no-ext-diff', '--', ...(old ? [old] : []), rel]);
    if (/^Binary files /m.test(out)) return { path: rel, mode, binary: true };
    return { path: rel, mode, diff: out.length > MAX_DIFF ? out.slice(0, MAX_DIFF) : out, truncated: out.length > MAX_DIFF };
  }
  // Contenu entier : le fichier du worktree, ou sa version d'avant s'il a été supprimé.
  let buf;
  if (exists) {
    buf = st.size > MAX_CONTENT ? await readStart(full, MAX_CONTENT) : await fs.readFile(full);
  } else {
    const { from } = await fromRef(dir, { base, scope });
    const out = await quiet(git(dir, [...Q, 'show', `${from}:${rel}`]));
    if (out === null) throw new Error('Ce fichier n’existe plus dans le worktree.');
    buf = Buffer.from(out);
  }
  if (isBinary(buf)) return { path: rel, mode, binary: true };
  return { path: rel, mode, content: buf.subarray(0, MAX_CONTENT).toString('utf8'), truncated: (st?.size || buf.length) > MAX_CONTENT, deleted: !exists };
}

async function readStart(full, n) {
  const h = await fs.open(full, 'r');
  try {
    const buf = Buffer.alloc(n);
    const { bytesRead } = await h.read(buf, 0, n, 0);
    return buf.subarray(0, bytesRead);
  } finally { await h.close(); }
}

// Tous les fichiers du projet (suivis par git et nouveaux non ignorés), pour parcourir le code.
export async function listFiles(dir) {
  const out = await git(dir, [...Q, 'ls-files', '--cached', '--others', '--exclude-standard', '-z']);
  const all = [...new Set(out.split('\0').filter(Boolean))].sort((x, y) => x.localeCompare(y));
  return { files: all.slice(0, MAX_LIST), truncated: all.length > MAX_LIST };
}
