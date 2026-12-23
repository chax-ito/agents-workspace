// Suivi des branches des worktrees : où en est chaque branche par rapport à la branche principale (avance, retard,
// conflits en cas de fusion), à son remote (poussée ou non), son dernier commit, ses changements non commités, et sa
// pull request GitHub (état, brouillon, revue, vérifications, fusion possible). Lecture seule : seul fetchRemote
// contacte le remote, à la demande du chef, et ne fait que mettre à jour les branches distantes connues localement.
import fs from 'node:fs/promises';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { git, run } from './git.js';

const quiet = (p) => p.then((v) => v, () => null);
const PR_URL = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+$/;

// « gauche droite » de git rev-list --left-right --count A...B : commits de A absents de B, puis l'inverse.
function leftRight(out) {
  const m = /^(\d+)\s+(\d+)/.exec(String(out || '').trim());
  return m ? { behind: +m[1], ahead: +m[2] } : null;
}
const refExists = async (cwd, ref) => !!(await quiet(git(cwd, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`])));

// Nombre d'entrées d'un git status --porcelain=v1 -z (un renommage compte pour une).
function statusCount(out) {
  const parts = String(out).split('\0');
  let n = 0;
  for (let i = 0; i < parts.length; i++) {
    if (!parts[i]) continue;
    n++;
    if (/^[RC]/.test(parts[i])) i++;
  }
  return n;
}

// La branche principale de référence : origin/<base> s'il est connu (la vraie branche principale, à jour au dernier
// fetch), sinon la branche locale.
async function mainRef(repo, base) {
  if (!base) return null;
  if (await refExists(repo, `refs/remotes/origin/${base}`)) return { ref: `refs/remotes/origin/${base}`, label: `origin/${base}` };
  if (await refExists(repo, `refs/heads/${base}`)) return { ref: `refs/heads/${base}`, label: base };
  return null;
}

// État de la branche principale elle-même : la copie locale est-elle en retard sur origin ? Dernier fetch.
export async function baseStatus(repo, base) {
  const [local, remote, commonDir] = await Promise.all([
    base ? refExists(repo, `refs/heads/${base}`) : false,
    base ? refExists(repo, `refs/remotes/origin/${base}`) : false,
    quiet(git(repo, ['rev-parse', '--path-format=absolute', '--git-common-dir'])),
  ]);
  const lr = local && remote ? leftRight(await quiet(git(repo, ['rev-list', '--left-right', '--count', `refs/remotes/origin/${base}...refs/heads/${base}`]))) : null;
  const st = commonDir ? await quiet(fs.stat(path.join(commonDir.trim(), 'FETCH_HEAD'))) : null;
  return { base, local, remote, localVsOrigin: lr, lastFetch: st ? st.mtimeMs : null };
}

// Suivi d'une branche (et de son worktree, s'il existe encore). Les références sont communes au dépôt : les
// comparaisons se font depuis le dépôt principal, seul l'état des fichiers se lit dans le worktree.
export async function branchTrack(repo, { worktreePath, branch, base }) {
  const exists = !!worktreePath && existsSync(worktreePath);
  const out = {
    exists, branchExists: false, head: null, files: null, main: null, vsMain: null, upstream: null, vsUpstream: null,
    remoteBranch: false, last: null, conflicts: null,
  };
  const ref = branch ? `refs/heads/${branch}` : null;
  const [hasBranch, main, remoteBranch, head, status] = await Promise.all([
    ref ? refExists(repo, ref) : false,
    mainRef(repo, base),
    branch ? refExists(repo, `refs/remotes/origin/${branch}`) : false,
    exists ? quiet(git(worktreePath, ['rev-parse', '--abbrev-ref', 'HEAD'])) : null,
    exists ? quiet(git(worktreePath, ['status', '--porcelain=v1', '-z', '--untracked-files=normal'])) : null,
  ]);
  Object.assign(out, { branchExists: hasBranch, remoteBranch, main: main?.label || null, head: head?.trim() || null, files: status === null ? null : statusCount(status) });
  if (!hasBranch) return out;
  const [vsMain, upstream, last] = await Promise.all([
    main ? quiet(git(repo, ['rev-list', '--left-right', '--count', `${main.ref}...${ref}`])) : null,
    // « branche@{u} » : git refuse la forme refs/heads/…@{u}.
    quiet(git(repo, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', `${branch}@{u}`])),
    quiet(git(repo, ['log', '-1', '--format=%h%x09%ct%x09%an%x09%s', ref])),
  ]);
  out.vsMain = leftRight(vsMain);
  out.upstream = upstream?.trim() || null;
  if (out.upstream) out.vsUpstream = leftRight(await quiet(git(repo, ['rev-list', '--left-right', '--count', `${out.upstream}...${ref}`])));
  if (last) {
    const [hash, ct, author, ...subject] = last.trim().split('\t');
    out.last = { hash, at: Number(ct) * 1000, author, subject: subject.join('\t') };
  }
  // Conflits si on fusionnait avec la branche principale : seulement si les deux ont avancé depuis le départ de la
  // branche. git merge-tree calcule la fusion sans toucher au worktree ni à l'index.
  if (main && out.vsMain) {
    if (!(out.vsMain.behind > 0 && out.vsMain.ahead > 0)) out.conflicts = [];
    else {
      try {
        await git(repo, ['merge-tree', '--write-tree', '--name-only', '--no-messages', main.ref, ref]);
        out.conflicts = [];
      } catch (e) {
        // Code 1 : conflits (la sortie commence par l'identifiant de l'arbre, puis les fichiers en conflit).
        const lines = String(e.stdout || '').split('\n').map((l) => l.trim()).filter(Boolean);
        out.conflicts = /^[0-9a-f]{40,64}$/.test(lines[0] || '') ? [...new Set(lines.slice(1))] : null;
      }
    }
  }
  return out;
}

// ---------- Pull requests GitHub (gh) ----------
const FIELDS = 'number,title,state,isDraft,url,headRefName,baseRefName,reviewDecision,mergeable,mergeStateStatus,statusCheckRollup,updatedAt,mergedAt,closedAt,additions,deletions,changedFiles,author';
const OK = new Set(['SUCCESS', 'NEUTRAL', 'SKIPPED']);
const FAILED = new Set(['FAILURE', 'ERROR', 'TIMED_OUT', 'CANCELLED', 'ACTION_REQUIRED', 'STARTUP_FAILURE', 'STALE']);

// Une PR telle que gh la décrit, résumée : vérifications comptées (réussies, en échec, en cours).
export function summarizePr(p) {
  let ok = 0, failed = 0, pending = 0;
  const failing = [];
  for (const c of Array.isArray(p?.statusCheckRollup) ? p.statusCheckRollup : []) {
    // CheckRun : status (QUEUED, IN_PROGRESS, COMPLETED…) puis conclusion ; StatusContext : state.
    const status = String(c?.status || '').toUpperCase();
    const result = String(c?.conclusion || c?.state || '').toUpperCase();
    if (status && status !== 'COMPLETED') pending++;
    else if (OK.has(result)) ok++;
    else if (FAILED.has(result)) { failed++; failing.push(String(c?.name || c?.context || 'vérification')); } else pending++;
  }
  const t = (v) => (v ? Date.parse(v) || null : null);
  return {
    number: Number(p?.number) || null, title: String(p?.title || ''), state: String(p?.state || '').toUpperCase(),
    isDraft: !!p?.isDraft, url: PR_URL.test(String(p?.url || '')) ? p.url : null,
    head: String(p?.headRefName || ''), base: String(p?.baseRefName || ''),
    review: p?.reviewDecision || null, mergeable: p?.mergeable || null, mergeState: p?.mergeStateStatus || null,
    checks: { ok, failed, pending, total: ok + failed + pending, failing: failing.slice(0, 5) },
    updatedAt: t(p?.updatedAt), mergedAt: t(p?.mergedAt), closedAt: t(p?.closedAt),
    additions: Number(p?.additions) || 0, deletions: Number(p?.deletions) || 0, changedFiles: Number(p?.changedFiles) || 0,
    author: p?.author?.login || null,
  };
}

// Les PR récentes du dépôt (ouvertes, fusionnées, fermées), en une seule requête. runGh : remplacé dans les tests.
export async function listPrs(repo, { runGh = run, limit = 200 } = {}) {
  const out = await runGh('gh', ['pr', 'list', '--state', 'all', '--limit', String(limit), '--json', FIELDS], { cwd: repo, timeout: 45000 });
  const list = JSON.parse(out);
  return Array.isArray(list) ? list.map(summarizePr) : [];
}

// L'état d'une seule PR, par son numéro (une tâche en attente surveille la sienne) : une requête légère, résumée
// comme dans listPrs. runGh : remplacé dans les tests.
export async function viewPr(repo, number, { runGh = run } = {}) {
  const n = Number(number);
  if (!Number.isInteger(n) || n <= 0) throw new Error('Numéro de PR invalide.');
  const out = await runGh('gh', ['pr', 'view', String(n), '--json', 'number,title,state,isDraft,url,headRefName,mergedAt,closedAt,updatedAt'], { cwd: repo, timeout: 30000 });
  return summarizePr(JSON.parse(out));
}

// La PR d'une branche : l'ouverte s'il y en a une, sinon la plus récente (fusionnée ou fermée).
export function prForBranch(prs, branch) {
  const b = String(branch || '').toLowerCase();
  const same = (prs || []).filter((p) => p.head.toLowerCase() === b);
  return same.find((p) => p.state === 'OPEN') || same.sort((x, y) => (y.updatedAt || 0) - (x.updatedAt || 0))[0] || null;
}

// Récupère les nouveautés du remote (branches distantes), sans rien changer aux branches locales ni aux worktrees.
export function fetchRemote(repo) {
  return git(repo, ['fetch', '--prune', '--quiet', 'origin'], { timeout: 120000 });
}
