// Tests du suivi des branches, sur de vrais dépôts git temporaires (un remote nu, un clone de travail), et des
// pull requests avec une fausse commande gh (aucun appel à GitHub).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { git } from './git.js';
import { branchTrack, baseStatus, summarizePr, prForBranch, listPrs, fetchRemote } from './tracking.js';
import { Office } from './office.js';

const isolated = path.join(os.tmpdir(), `bureau-gitconfig-tracking-${process.pid}`);
await fs.writeFile(isolated, '');
process.env.GIT_CONFIG_GLOBAL = isolated;
process.env.GIT_CONFIG_NOSYSTEM = '1';
after(() => fs.rm(isolated, { force: true }));

const ident = ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid'];
async function commit(dir, file, text, msg) {
  await fs.writeFile(path.join(dir, file), text);
  await git(dir, ['add', '.']);
  await git(dir, [...ident, 'commit', '-q', '-m', msg]);
}

// origin (nu) ← repo. Branches : feat/a (2 commits, poussée), feat/conflit (même ligne que main), feat/locale
// (jamais poussée). Puis main avance sur origin (depuis un autre clone) et repo récupère (fetch) sans fusionner.
async function setup({ worktree = true } = {}) {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'bureau-tracking-'));
  const origin = path.join(base, 'origin.git');
  const repo = path.join(base, 'repo');
  await git(base, ['init', '-q', '--bare', '-b', 'main', origin]);
  await git(base, ['clone', '-q', origin, repo]);
  await commit(repo, 'a.txt', 'ligne 1\nligne 2\n', 'init');
  await git(repo, ['push', '-q', '-u', 'origin', 'main']);
  await git(repo, ['checkout', '-q', '-b', 'feat/a']);
  await commit(repo, 'b.txt', 'b\n', 'b');
  await commit(repo, 'c.txt', 'c\n', 'c');
  await git(repo, ['push', '-q', '-u', 'origin', 'feat/a']);
  await git(repo, ['checkout', '-q', '-b', 'feat/conflit', 'main']);
  await commit(repo, 'a.txt', 'ligne 1 côté branche\nligne 2\n', 'branche');
  await git(repo, ['checkout', '-q', '-b', 'feat/locale', 'main']);
  await commit(repo, 'd.txt', 'd\n', 'd');
  await git(repo, ['checkout', '-q', 'main']);
  // main avance sur origin, depuis un autre clone.
  const other = path.join(base, 'other');
  await git(base, ['clone', '-q', origin, other]);
  await commit(other, 'a.txt', 'ligne 1 côté main\nligne 2\n', 'main avance');
  await git(other, ['push', '-q', 'origin', 'main']);
  await fetchRemote(repo);
  // Un worktree pour feat/a, avec un changement non commité.
  const wt = path.join(base, 'wt-a');
  if (worktree) {
    await git(repo, ['worktree', 'add', '-q', wt, 'feat/a']);
    await fs.writeFile(path.join(wt, 'b.txt'), 'b modifié\n');
  }
  return { base, repo, wt };
}

test('branches : avance et retard sur origin/main, remote, dernier commit, fichiers non commités, conflits', async () => {
  const { repo, wt } = await setup();
  const a = await branchTrack(repo, { worktreePath: wt, branch: 'feat/a', base: 'main' });
  assert.equal(a.main, 'origin/main');
  assert.deepEqual(a.vsMain, { behind: 1, ahead: 2 });
  assert.deepEqual([a.upstream, a.vsUpstream, a.remoteBranch], ['origin/feat/a', { behind: 0, ahead: 0 }, true]);
  assert.deepEqual([a.head, a.files, a.last.subject], ['feat/a', 1, 'c']);
  assert.deepEqual(a.conflicts, []);
  const c = await branchTrack(repo, { worktreePath: null, branch: 'feat/conflit', base: 'main' });
  assert.deepEqual(c.conflicts, ['a.txt']);
  assert.equal(c.exists, false);
  const l = await branchTrack(repo, { worktreePath: null, branch: 'feat/locale', base: 'main' });
  assert.deepEqual([l.upstream, l.remoteBranch, l.vsMain.ahead], [null, false, 1]);
  assert.equal((await branchTrack(repo, { branch: 'inexistante', base: 'main' })).branchExists, false);
  // La branche main locale n'a pas suivi origin/main.
  const b = await baseStatus(repo, 'main');
  assert.deepEqual(b.localVsOrigin, { behind: 1, ahead: 0 });
  assert.ok(b.lastFetch > Date.now() - 600000, 'date du dernier fetch');
});

test('pull requests : vérifications résumées, PR d’une branche, adresse vérifiée', async () => {
  const raw = [
    { number: 7, title: 'Ancienne', state: 'CLOSED', headRefName: 'feat/a', url: 'https://github.com/o/r/pull/7', updatedAt: '2026-01-01T00:00:00Z', statusCheckRollup: [] },
    {
      number: 9, title: 'Export', state: 'OPEN', isDraft: true, headRefName: 'Feat/A', url: 'https://github.com/o/r/pull/9', reviewDecision: 'CHANGES_REQUESTED', mergeable: 'CONFLICTING',
      updatedAt: '2026-02-01T00:00:00Z', author: { login: 'lea' },
      statusCheckRollup: [
        { __typename: 'CheckRun', name: 'tests', status: 'COMPLETED', conclusion: 'FAILURE' },
        { __typename: 'CheckRun', name: 'lint', status: 'COMPLETED', conclusion: 'SUCCESS' },
        { __typename: 'CheckRun', name: 'build', status: 'IN_PROGRESS', conclusion: '' },
        { __typename: 'StatusContext', context: 'ci/legacy', state: 'SUCCESS' },
      ],
    },
    { number: 10, state: 'MERGED', headRefName: 'feat/b', url: 'javascript:alert(1)' },
  ];
  const calls = [];
  const runGh = async (cmd, args, opts) => { calls.push([cmd, args, opts.cwd]); return JSON.stringify(raw); };
  const prs = await listPrs('/depot', { runGh });
  assert.equal(calls[0][0], 'gh');
  assert.ok(calls[0][1].includes('--json'));
  const pr = prForBranch(prs, 'feat/a');
  assert.deepEqual([pr.number, pr.isDraft, pr.review, pr.mergeable, pr.author], [9, true, 'CHANGES_REQUESTED', 'CONFLICTING', 'lea']);
  assert.deepEqual(pr.checks, { ok: 2, failed: 1, pending: 1, total: 4, failing: ['tests'] });
  assert.equal(prForBranch(prs, 'feat/b').url, null, 'une adresse qui n’est pas celle d’une PR GitHub est écartée');
  assert.equal(prForBranch(prs, 'feat/inconnue'), null);
  assert.equal(summarizePr({}).checks.total, 0);
});

test('vue d’ensemble du bureau : worktrees des tâches et conservés, PR rattachée au worktree', async () => {
  const { base, repo } = await setup({ worktree: false });
  const office = new Office({ dataDir: path.join(base, 'data'), forceMode: 'simulated', simSpeed: 40 });
  await office.init();
  const project = await office.addProject(repo);
  const task = await office.createTask({ name: 'Export', branch: 'feat/a', projectIds: [project.id] });
  // Un worktree laissé par une tâche close.
  const old = await office.createTask({ name: 'Locale', branch: 'feat/locale', projectIds: [project.id] });
  await office.closeTask(old.id, {});
  const runGh = async () => JSON.stringify([{ number: 12, state: 'OPEN', headRefName: 'feat/a', url: 'https://github.com/o/r/pull/12', statusCheckRollup: [] }]);
  // Le remote du test n'est pas sur GitHub : on fait comme s'il l'était.
  await git(repo, ['remote', 'set-url', 'origin', 'https://github.com/o/r.git']);
  const view = await office.worktreesOverview({ runGh });
  const p = view.projects[0];
  assert.equal(p.isGitHub, true);
  const rows = Object.fromEntries(p.rows.map((r) => [r.branch, r]));
  assert.deepEqual([rows['feat/a'].kind, rows['feat/a'].taskName, rows['feat/a'].vsMain], ['task', 'Export', { behind: 1, ahead: 2 }]);
  assert.equal(rows['feat/a'].pr.number, 12);
  assert.equal(rows['feat/locale'].kind, 'kept');
  // La PR est désormais celle du worktree de la tâche, et peut s'ouvrir depuis le suivi.
  assert.equal(office.data.tasks.find((t) => t.id === task.id).worktrees[0].pr.number, 12);
  assert.throws(() => office.openTrackedPr(project.id, 99), /plus connue/);
  await git(repo, ['remote', 'set-url', 'origin', path.join(base, 'origin.git')]);
  const again = await office.fetchProject(project.id, { runGh });
  assert.equal(again.isGitHub, false);
  await office.shutdown();
  await fs.rm(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});
