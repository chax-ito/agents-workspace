// Livraison d'un worktree : récapitulatif des changements, puis commit, push et pull request (gh).
// Les messages passent par l'entrée standard et aucune commande ne passe par un shell.
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { git, run, isValidBranchName } from './git.js';

const MODEL_NAMES = { senior: 'Claude Opus 5.5', poly: 'Claude Sonnet 5.5', junior: 'Claude Haiku 5.5' };
const PREFIXES = { fix: 'fix', feat: 'feat', docs: 'docs', doc: 'docs', chore: 'chore', refactor: 'refactor', test: 'test', perf: 'perf' };
// Noms qui ressemblent à des secrets : signalés à l'écran avant le commit.
const SENSITIVE = /(^|\/)(\.env(\.[^/]*)?|\.npmrc|\.pypirc|\.netrc|\.git-credentials|id_(rsa|dsa|ecdsa|ed25519)|credentials(\.json)?|secrets?\.(json|ya?ml|toml|txt))$|\.(pem|key|p12|pfx|jks|keystore)$/i;
const LARGE = 5 * 1024 * 1024;
// Opérations git en cours qui interdisent de livrer.
const OPERATIONS = [['MERGE_HEAD', 'une fusion (merge)'], ['rebase-merge', 'un rebase'], ['rebase-apply', 'un rebase'], ['CHERRY_PICK_HEAD', 'un cherry-pick'], ['REVERT_HEAD', 'un revert']];
const AUTH_FAILED = /authentication failed|could not read (username|password)|terminal prompts disabled|invalid username or password|permission to .* denied|returned error: 403/i;

const quiet = (p) => p.then((v) => v, () => null);
const exists = (file) => fs.access(file).then(() => true, () => false);

// Disponibilité de gh (GitHub CLI) : seul un résultat positif est mis en cache, pour qu'une connexion faite entre-temps soit vue tout de suite.
let ghCache = null;
export async function ghStatus() {
  if (ghCache && Date.now() - ghCache.at < 60000) return ghCache.value;
  const version = await quiet(run('gh', ['--version'], { timeout: 10000 }));
  const auth = version !== null ? await quiet(run('gh', ['auth', 'status', '--hostname', 'github.com'], { timeout: 15000 })) : null;
  const value = { installed: version !== null, loggedIn: auth !== null };
  ghCache = value.loggedIn ? { at: Date.now(), value } : null;
  return value;
}

const change = (xy) => (/D/.test(xy) ? 'supprimé' : /R/.test(xy) ? 'renommé' : /C/.test(xy) ? 'copié' : /A/.test(xy) ? 'ajouté' : 'modifié');

// git status --porcelain=v2 -z --branch : branche courante et fichiers, avec l'état des sous-modules.
export function parseStatus(out) {
  const files = [];
  let head = null;
  const parts = out.split('\0');
  for (let i = 0; i < parts.length; i++) {
    const e = parts[i];
    if (!e) continue;
    if (e.startsWith('# branch.head ')) { head = e.slice(14); continue; }
    if (e[0] === '#' || e[0] === '!') continue;
    if (e[0] === '?') {
      const p = e.slice(2);
      // Malgré --untracked-files=all, un dossier listé tel quel est un dépôt git imbriqué : git add en ferait un lien cassé.
      if (p.endsWith('/')) files.push({ path: p, status: 'dépôt imbriqué', committable: false, note: 'dépôt git imbriqué : il ne sera pas commité' });
      else files.push({ path: p, status: 'nouveau', committable: true, unstaged: true });
      continue;
    }
    const f = e.split(' ');
    const xy = f[1], sub = f[2];
    if (e[0] === 'u') { files.push({ path: f.slice(10).join(' '), status: 'en conflit', committable: false }); continue; }
    const file = { path: f.slice(e[0] === '2' ? 9 : 8).join(' '), status: change(xy), committable: true, unstaged: xy[1] !== '.' };
    if (e[0] === '2') file.orig = parts[++i];
    if (sub[0] === 'S') {
      // Sous-module : seul un nouveau commit référencé se commite ici ; ses changements internes se livrent dans le sous-module.
      file.status = 'sous-module';
      if (sub[1] !== 'C' && !/[AD]/.test(xy)) Object.assign(file, { committable: false, note: 'changements internes au sous-module : à livrer dans le sous-module lui-même' });
      else if (sub[2] === 'M' || sub[3] === 'U') file.note = 'seul le nouveau commit du sous-module est livré, pas ses changements internes';
    }
    files.push(file);
  }
  return { head, files };
}

// git diff --numstat -z : « ajouts\tsuppressions\tchemin », ou pour un renommage « ajouts\tsuppressions\t » puis ancien et nouveau chemins.
function parseNumstat(out) {
  const stats = new Map();
  const parts = (out || '').split('\0');
  for (let i = 0; i < parts.length; i++) {
    const m = /^(-|\d+)\t(-|\d+)\t([\s\S]*)$/.exec(parts[i]);
    if (!m) continue;
    let file = m[3];
    if (!file) { i += 2; file = parts[i]; }
    if (file) stats.set(file, { add: m[1] === '-' ? null : Number(m[1]), del: m[2] === '-' ? null : Number(m[2]) });
  }
  return stats;
}

// Une adresse de remote peut contenir un identifiant ou un jeton : on ne l'affiche jamais en clair.
export const maskUrl = (url) => url && url.replace(/^([a-z][\w+.-]*:\/\/)[^@/]*@/i, '$1***@');

// Coupe un texte trop long à la fin d'un mot, avec des points de suspension.
export function clip(text, max) {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:.(-]+$/, '')}…`;
}

const andList = (xs) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} et ${xs[xs.length - 1]}` : xs[0] || '');

// target : le worktree livré. { worktreePath, branch, taskName, brief, members: [{ name, mission, summary, report, mode, role }],
// siblings: [{ project, branch, pr }] } (les autres dépôts de la même tâche).
function defaultMessage(target) {
  const members = target.members || [];
  const prefix = PREFIXES[target.branch.split('/')[0]] || 'feat';
  // Un seul membre : sa mission ; plusieurs (ou aucun) : le nom de la tâche.
  const what = String((members.length === 1 ? members[0].mission : target.taskName) || target.branch);
  const subject = clip(`${prefix}: ${what.charAt(0).toLowerCase()}${what.slice(1)}`.replace(/\s+/g, ' ').trim(), 72);
  const names = members.map((m) => m.name);
  const lines = [subject, '', names.length ? `Travail réalisé par ${andList(names)} depuis Agents’ Workspace.` : 'Livré depuis Agents’ Workspace.'];
  // Le résumé du dernier tour terminé (pas la ligne d'état, qui peut dire « En pause » ou « Travail livré »).
  const summaries = members.filter((m) => m.summary);
  if (summaries.length === 1 && members.length === 1) lines.push('', summaries[0].summary);
  else if (summaries.length) lines.push('', ...summaries.map((m) => `- ${m.name} : ${m.summary}`));
  const models = [...new Set(members.filter((m) => m.mode === 'real').map((m) => MODEL_NAMES[m.role] || 'Claude'))];
  if (models.length) lines.push('', ...models.map((n) => `Co-Authored-By: ${n} <noreply@anthropic.com>`));
  return lines.join('\n');
}

// Compte rendu du dernier tour réussi (jamais une erreur), coupé proprement : un bloc de code ouvert est refermé.
function cleanReport(m, max) {
  const report = clip((m.report || m.summary || '').trim(), max);
  return (report.match(/^(```|~~~)/gm) || []).length % 2 ? `${report}\n\`\`\`` : report;
}

function defaultBody(target, commits) {
  const members = target.members || [];
  const parts = [];
  if (target.taskName) parts.push(`## Tâche\n\n${target.taskName}${target.brief ? `\n\n${clip(target.brief, 4000)}` : ''}`);
  if (members.length === 1) parts.push(`## Mission\n\n${members[0].mission}`);
  else if (members.length) parts.push(`## Missions\n\n${members.map((m) => `- ${m.name} : ${m.mission}`).join('\n')}`);
  const reports = members.map((m) => ({ name: m.name, text: cleanReport(m, members.length > 1 ? 3000 : 6000) })).filter((r) => r.text);
  const summary = reports.length === 1 && members.length === 1 ? reports[0].text
    : reports.length ? reports.map((r) => `### ${r.name}\n\n${r.text}`).join('\n\n') : commits.map((c) => `- ${c}`).join('\n');
  parts.push(`## Résumé\n\n${summary || '(voir les commits)'}`);
  const siblings = target.siblings || [];
  if (siblings.length) {
    parts.push(`## Autres dépôts de la tâche\n\n${siblings.map((s) => `- ${s.project} (branche \`${s.branch}\`) : ${s.pr?.url ? `PR #${s.pr.number} ${s.pr.url}` : 'pas encore de pull request'}`).join('\n')}`);
  }
  const who = members.map((m) => `${m.name}${m.mode === 'real' ? ` (session Claude Code, ${MODEL_NAMES[m.role] || 'Claude'})` : ''}`);
  parts.push(`---\nLivré depuis Agents’ Workspace${who.length ? ` : travail réalisé par ${andList(who)}` : ''}.`);
  return parts.join('\n\n');
}

export async function inspect(target, project) {
  const dir = target.worktreePath;
  const base = project.base || 'main';
  const [statusOut, numstat, localBase, remoteBase, opPaths, remoteUrl, upstream] = await Promise.all([
    git(dir, ['status', '--porcelain=v2', '-z', '--branch', '--untracked-files=all']),
    quiet(git(dir, ['-c', 'core.quotePath=false', 'diff', 'HEAD', '--numstat', '-z'])),
    quiet(git(dir, ['rev-parse', '--verify', '--quiet', `refs/heads/${base}^{commit}`])),
    quiet(git(dir, ['rev-parse', '--verify', '--quiet', `refs/remotes/origin/${base}^{commit}`])),
    quiet(git(dir, ['rev-parse', '--path-format=absolute', ...OPERATIONS.flatMap(([p]) => ['--git-path', p])])),
    quiet(git(dir, ['remote', 'get-url', 'origin'])),
    quiet(git(dir, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}'])),
  ]);
  const { head, files } = parseStatus(statusOut);
  const stats = parseNumstat(numstat);
  for (const f of files) Object.assign(f, stats.get(f.path) || {});
  await Promise.all(files.slice(0, 500).map(async (f) => {
    if (!f.committable || f.status === 'supprimé') return;
    if (SENSITIVE.test(f.path)) f.sensitive = true;
    const st = await quiet(fs.stat(path.join(dir, f.path)));
    if (st?.isFile() && st.size > LARGE) f.size = st.size;
  }));

  // Les commits de la branche : ceux qui ne sont ni dans la base locale ni dans celle d'origin. La locale est souvent
  // en retard : les commits récupérés en rebasant ou en fusionnant origin/<base> ne sont pas ceux de la branche.
  const baseRefs = [localBase && `refs/heads/${base}`, remoteBase && `refs/remotes/origin/${base}`].filter(Boolean);
  const [aheadOut, logOut] = baseRefs.length ? await Promise.all([
    quiet(git(dir, ['rev-list', '--count', 'HEAD', '--not', ...baseRefs])),
    quiet(git(dir, ['log', '--format=%h %s', '-n', '20', 'HEAD', '--not', ...baseRefs])),
  ]) : [null, null];

  let operation = null;
  const opFiles = (opPaths || '').split(/\r?\n/).filter(Boolean);
  for (let i = 0; i < opFiles.length && !operation; i++) if (await exists(opFiles[i])) operation = OPERATIONS[i][1];

  const url = remoteUrl ? remoteUrl.trim() : null;
  const isGitHub = !!url && /github\.com[:/]/i.test(url);
  const gh = isGitHub ? await ghStatus() : { installed: false, loggedIn: false };
  let pr = null, lastPr = null, prChecked = false;
  if (isGitHub && gh.loggedIn) {
    // gh pr list --head ne garde que les PR de cette branche ; seule une PR ouverte empêche d'en créer une autre.
    const list = await quiet(run('gh', ['pr', 'list', `--head=${target.branch}`, '--state=all', '--limit=10', '--json=url,number,state,isDraft'], { cwd: dir, timeout: 20000 }));
    if (list !== null) {
      try {
        const prs = JSON.parse(list);
        pr = prs.find((p) => p.state === 'OPEN') || null;
        lastPr = pr ? null : prs[0] || null;
        prChecked = true;
      } catch { /* sortie inattendue : on ne sait pas */ }
    }
  }

  const conflicts = files.some((f) => f.status === 'en conflit');
  const blocker = operation ? `${operation[0].toUpperCase()}${operation.slice(1)} est en cours dans ce poste : termine ou annule cette opération avant de livrer.`
    : head !== target.branch ? `Le poste n’est plus sur la branche ${target.branch} (branche actuelle : ${head === '(detached)' || !head ? 'aucune, HEAD détachée' : head}). Remets-le sur sa branche avant de livrer.`
      : conflicts ? 'Le worktree contient des conflits non résolus : règle-les avant de livrer.' : null;
  const message = defaultMessage(target);
  const commits = (logOut || '').split('\n').filter(Boolean);
  const fingerprint = createHash('sha1').update(JSON.stringify([head, files.map((f) => [f.status, f.path, f.orig, f.add, f.del, f.committable])])).digest('hex').slice(0, 16);
  return {
    branch: target.branch, head, base, baseFound: baseRefs.length > 0, blocker, files, conflicts, operation,
    commitsAhead: aheadOut === null ? null : Number(aheadOut.trim() || 0), commits,
    remote: maskUrl(url), hasRemote: !!url, upstream: upstream ? upstream.trim() : null, isGitHub, gh, pr, lastPr, prChecked,
    fingerprint,
    defaultMessage: message,
    defaultTitle: message.split('\n')[0],
    defaultBody: defaultBody(target, commits),
  };
}

// Garde le début et surtout la fin d'un message d'erreur : la cause (hook, lint…) est d'ordinaire à la fin.
function tail(text, max = 14) {
  const lines = String(text).split('\n').filter((l) => l.trim());
  return lines.length <= max ? lines.join('\n') : [...lines.slice(0, 2), '…', ...lines.slice(-(max - 3))].join('\n');
}

// Étapes : commit des fichiers affichés, push, puis PR. S'arrête à la première erreur et dit ce qui a déjà été fait.
export async function deliver(target, project, { message, push, pr, expected }) {
  const dir = target.worktreePath;
  const info = await inspect(target, project);
  if (info.blocker) throw new Error(info.blocker);
  // Ce qui est commité doit être exactement ce que le chef a vu et validé.
  if (expected !== info.fingerprint) throw new Error('Les changements du poste ont évolué depuis l’affichage du récapitulatif. Vérifie la liste mise à jour, puis relance la livraison.');
  const done = { committed: null, pushed: false, pr: info.pr };
  const fail = (label, detail) => {
    const parts = [done.committed && `commit ${done.committed} créé`, done.pushed && 'branche poussée'].filter(Boolean);
    const text = `${parts.length ? `${parts.join(', ')} ; ` : ''}${label} : ${detail}`;
    return Object.assign(new Error(text.charAt(0).toUpperCase() + text.slice(1)), { done });
  };
  const step = async (label, fn, hint = () => '') => {
    try { return await fn(); } catch (e) { throw fail(label, `${tail(e.message)}${hint(e.message)}`); }
  };

  const toCommit = info.files.filter((f) => f.committable);
  if (toCommit.length) {
    const text = String(message || '').trim();
    if (!text) throw new Error('Écris un message de commit.');
    await step('commit impossible', async () => {
      // Seuls les chemins affichés sont ajoutés, pris littéralement (pas de motifs) ; une liste vide ajouterait tout.
      const paths = toCommit.filter((f) => f.unstaged).map((f) => f.path);
      if (paths.length) await git(dir, ['--literal-pathspecs', 'add', '-A', '--pathspec-from-file=-', '--pathspec-file-nul'], { input: `${paths.join('\0')}\0` });
      // Les hooks du dépôt (pre-commit…) s'exécutent normalement : pas de --no-verify.
      await git(dir, ['commit', '-F', '-'], { input: `${text}\n`, timeout: 180000 });
      done.committed = (await git(dir, ['rev-parse', '--short', 'HEAD'])).trim();
    });
  }

  if (push || pr) {
    if (!info.hasRemote) throw fail('push impossible', 'ce dépôt n’a pas de remote « origin ».');
    // Refspec complète : la branche du worktree, et seulement elle, sans interprétation (« +branche » forcerait le push).
    const refspec = `refs/heads/${target.branch}:refs/heads/${target.branch}`;
    const scopeHint = (msg) => (/workflow/i.test(msg) && /scope/i.test(msg) ? '\nAstuce : autorise gh à modifier les workflows avec « gh auth refresh -s workflow ».' : '');
    await step('push impossible', async () => {
      try {
        await git(dir, ['push', '-u', 'origin', refspec], { timeout: 180000 });
      } catch (e) {
        if (!(info.isGitHub && info.gh.loggedIn && AUTH_FAILED.test(e.message))) throw e;
        // Les identifiants habituels de git ont échoué : nouvel essai avec ceux de gh, pour cette commande seulement.
        await git(dir, ['-c', 'credential.helper=', '-c', 'credential.helper=!gh auth git-credential', 'push', '-u', 'origin', refspec], { timeout: 180000 });
      }
    }, scopeHint);
    done.pushed = true;
  }

  if (pr && !info.pr) {
    if (!info.isGitHub) throw fail('pull request impossible', 'le remote n’est pas sur GitHub.');
    if (!info.gh.loggedIn) throw fail('pull request impossible', 'gh (GitHub CLI) n’est pas installé ou pas connecté.');
    const base = String(pr.base || info.base).trim();
    if (/^[-+]/.test(base) || !(await isValidBranchName(base))) throw fail('pull request impossible', `la branche cible « ${base} » n’est pas un nom de branche valide.`);
    const title = String(pr.title || info.defaultTitle).trim().slice(0, 250);
    const args = ['pr', 'create', `--base=${base}`, `--head=${target.branch}`, `--title=${title}`, '--body-file=-'];
    if (pr.draft) args.push('--draft');
    // La description est publiée telle qu'affichée, même vide.
    const out = await step('pull request impossible', () => run('gh', args, { cwd: dir, input: String(pr.body ?? info.defaultBody), timeout: 60000 }));
    const url = (out.match(/https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+/) || [])[0] || null;
    done.pr = { url, number: Number((url?.match(/\/pull\/(\d+)/) || [])[1]) || null, state: 'OPEN', isDraft: !!pr.draft };
  }
  return done;
}
