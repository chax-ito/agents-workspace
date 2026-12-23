// Fin d'un poste : départ d'un membre, retrait d'un worktree de sa tâche (avec ou sans suppression du dossier et de
// la branche), worktrees conservés, clôture d'une tâche, débranchement d'un projet. Sur de vrais dépôts git
// temporaires, avec des sessions simulées.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Office } from './office.js';
import { git, branchExists } from './git.js';

const isolated = path.join(os.tmpdir(), `bureau-gitconfig-release-${process.pid}`);
await fs.writeFile(isolated, '');
process.env.GIT_CONFIG_GLOBAL = isolated;
process.env.GIT_CONFIG_NOSYSTEM = '1';

async function setup(t) {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'bureau-rel-'));
  t.after(() => fs.rm(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  const repo = path.join(base, 'shop');
  await fs.mkdir(repo);
  await git(repo, ['init', '-q', '-b', 'main']);
  await git(repo, ['config', 'user.name', 'Test']);
  await git(repo, ['config', 'user.email', 'test@example.invalid']);
  await fs.writeFile(path.join(repo, 'README.md'), '# Shop\n');
  await git(repo, ['add', '.']);
  await git(repo, ['commit', '-q', '-m', 'init']);
  const office = new Office({ dataDir: path.join(base, 'data'), forceMode: 'simulated', simSpeed: 40 });
  await office.init();
  t.after(() => office.shutdown());
  const project = await office.addProject(repo);
  // Une tâche sur ce dépôt (un worktree sur la branche demandée).
  const task = async (branch) => {
    const tk = await office.createTask({ name: `Tâche ${branch}`, branch, projectIds: [project.id] });
    return { task: tk, wt: tk.worktrees[0] };
  };
  // Un membre en pause dans le worktree d'une tâche.
  const recruit = async (tk, wt) => {
    const a = await office.recruit({ taskId: tk.id, worktreeId: wt.id, mission: 'Mission' });
    await office.pause(a.id);
    return a;
  };
  return { base, repo, office, project, task, recruit };
}

test('retirer un worktree de sa tâche : refusé tant qu’un membre y travaille, rien de perdu sans accord', async (t) => {
  const { repo, office, task, recruit } = await setup(t);
  const { task: tk, wt } = await task('feat/propre');
  const a = await recruit(tk, wt);
  await assert.rejects(office.removeTaskWorktree(tk.id, wt.id, { removeWorktree: true }), new RegExp(`${a.name} y travaille encore`));
  await office.release(a.id);
  assert.equal(existsSync(wt.path), true, 'le départ d’un membre laisse le worktree à la tâche');

  // Un changement non commité : refus, et le worktree reste dans la tâche.
  await fs.writeFile(path.join(wt.path, 'brouillon.txt'), 'en cours');
  await assert.rejects(office.removeTaskWorktree(tk.id, wt.id, { removeWorktree: true }), /1 changement non commité/);
  assert.equal(office.getState().tasks[0].worktrees.length, 1);

  // Un commit propre à la branche : la branche ne part pas sans « Supprimer quand même ».
  await git(wt.path, ['add', '.']);
  await git(wt.path, ['commit', '-q', '-m', 'brouillon']);
  await assert.rejects(office.removeTaskWorktree(tk.id, wt.id, { removeWorktree: true, deleteBranch: true }), /1 commit ni poussé ni fusionné/);

  // Worktree supprimé, branche gardée (elle contient le commit).
  const out = await office.removeTaskWorktree(tk.id, wt.id, { removeWorktree: true });
  assert.deepEqual([out.worktreeRemoved, out.branchDeleted, out.warning, out.detached], [true, false, null, true]);
  assert.equal(existsSync(wt.path), false);
  assert.equal(await branchExists(repo, 'feat/propre'), true);
  assert.equal(office.getState().tasks[0].worktrees.length, 0);
});

test('libérer un membre en fermant son worktree : seul le dernier à y travailler le peut, rien de perdu sans accord, tâche close sur demande', async (t) => {
  const { repo, office, task, recruit } = await setup(t);
  const { task: tk, wt } = await task('feat/infos');
  const a = await recruit(tk, wt);
  const b = await recruit(tk, wt);
  let info = await office.releaseInfo(a.id);
  assert.deepEqual([info.mates, info.lastOfTask, info.onlyWorktree, info.files, info.inTask], [[b.name], false, true, 0, true]);
  await assert.rejects(office.release(a.id, { removeWorktree: true }), new RegExp(`${b.name} travaille encore dans ce worktree`));
  assert.ok(office.getState().agents.some((x) => x.id === a.id), 'refusé avant tout départ');
  await office.release(b.id);

  // Un changement non commité : refus sans « Supprimer quand même », et le membre reste à son poste.
  await fs.writeFile(path.join(wt.path, 'notes.txt'), 'trouvailles');
  await assert.rejects(office.release(a.id, { removeWorktree: true }), /1 changement non commité/);
  assert.ok(office.getState().agents.some((x) => x.id === a.id));

  // Accord donné, mais sur un contenu qui a changé depuis : il part, le worktree et la tâche restent.
  info = await office.releaseInfo(a.id);
  assert.equal(info.lastOfTask, true);
  await fs.writeFile(path.join(wt.path, 'notes.txt'), 'trouvailles, et la suite');
  const kept = await office.release(a.id, { removeWorktree: true, force: true, expected: info.changesKey, closeTask: true });
  assert.deepEqual([kept.detached, kept.worktreeRemoved, kept.taskClosed], [false, false, false]);
  assert.match(kept.warning, /Rien n’a été supprimé.*retirer depuis son panneau.*La tâche reste ouverte/);
  assert.equal(existsSync(wt.path), true);
  assert.deepEqual(office.getState().tasks.map((x) => x.worktrees.length), [1]);
  assert.equal(office.getState().agents.length, 0);

  // Un nouveau membre, qui part en fermant le worktree, sa branche (sans commit) et la tâche.
  const c = await recruit(tk, wt);
  info = await office.releaseInfo(c.id);
  const out = await office.release(c.id, { removeWorktree: true, force: true, expected: info.changesKey, deleteBranch: true, closeTask: true });
  assert.deepEqual([out.detached, out.worktreeRemoved, out.branchDeleted, out.taskClosed, out.warning], [true, true, true, true, null]);
  assert.equal(existsSync(wt.path), false);
  assert.equal(await branchExists(repo, 'feat/infos'), false);
  assert.equal(office.getState().tasks.length, 0);
});

test('libérer sans fermer le worktree : il reste à la tâche, comme avant', async (t) => {
  const { office, task, recruit } = await setup(t);
  const { task: tk, wt } = await task('feat/garde');
  const a = await recruit(tk, wt);
  const out = await office.release(a.id, { closeTask: true }); // sans fermeture du worktree, la tâche n'est pas close
  assert.deepEqual([out.detached, out.worktreeRemoved, out.taskClosed, out.warning], [false, false, false, null]);
  assert.equal(existsSync(wt.path), true);
  assert.equal(office.getState().tasks.length, 1);
});

test('retirer un worktree en supprimant aussi la branche quand elle ne contient rien d’unique', async (t) => {
  const { repo, office, task } = await setup(t);
  const { task: tk, wt } = await task('feat/vide');
  const out = await office.removeTaskWorktree(tk.id, wt.id, { removeWorktree: true, deleteBranch: true });
  assert.deepEqual([out.worktreeRemoved, out.branchDeleted], [true, true]);
  assert.equal(await branchExists(repo, 'feat/vide'), false);
  // Plus aucun poste : le dossier des worktrees a disparu aussi.
  assert.equal(existsSync(`${repo}.worktrees`), false);
});

test('worktrees conservés : un worktree retiré sans suppression est listé, supprimable, et repris par une nouvelle tâche', async (t) => {
  const { office, project, task } = await setup(t);
  const { task: old, wt: gone } = await task('feat/ancien');
  const { wt: here } = await task('feat/present');
  const out = await office.removeTaskWorktree(old.id, gone.id);
  assert.deepEqual([out.detached, out.worktreeRemoved], [true, false]);
  let info = await office.projectInfo(project.id);
  assert.deepEqual(info.tasks.map((x) => x.branch).sort(), ['feat/present']);
  assert.deepEqual(info.kept.map((k) => [k.branch, k.files, k.canDeleteBranch]), [['feat/ancien', 0, true]]);

  // Le worktree d'une tâche n'est jamais supprimé par cette voie, ni le dépôt lui-même.
  await assert.rejects(office.removeWorktree(project.id, here.path), /plus disponible/);
  await assert.rejects(office.removeWorktree(project.id, project.path), /plus disponible/);

  // Une nouvelle tâche sur la même branche reprend le dossier conservé, avec son contenu.
  await fs.writeFile(path.join(gone.path, 'notes.txt'), 'à reprendre');
  const again = await office.createTask({ name: 'Reprise', branch: 'feat/ancien', projectIds: [project.id] });
  assert.equal(again.worktrees[0].path, gone.path);
  assert.equal(existsSync(path.join(gone.path, 'notes.txt')), true);
  info = await office.projectInfo(project.id);
  assert.equal(info.kept.length, 0);

  // Retiré à nouveau puis supprimé depuis le panneau du projet.
  await fs.rm(path.join(gone.path, 'notes.txt'));
  await office.removeTaskWorktree(again.id, again.worktrees[0].id);
  const del = await office.removeWorktree(project.id, gone.path, { deleteBranch: true });
  assert.deepEqual([del.worktreeRemoved, del.branchDeleted], [true, true]);
  assert.equal(existsSync(here.path), true);
});

test('clore une tâche : membres libérés sur confirmation, worktrees propres supprimés, branches gardées', async (t) => {
  const { repo, office, project, recruit } = await setup(t);
  const second = path.join(path.dirname(repo), 'api');
  await fs.mkdir(second);
  await git(second, ['init', '-q', '-b', 'main']);
  await fs.writeFile(path.join(second, 'index.js'), '// api\n');
  await git(second, ['add', '.']);
  await git(second, ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-q', '-m', 'init']);
  const api = await office.addProject(second);
  const tk = await office.createTask({ name: 'Favoris', branch: 'feat/favoris', projectIds: [project.id, api.id] });
  const [front, back] = tk.worktrees;
  const a = await recruit(tk, front);
  const b = await recruit(tk, back);
  await fs.writeFile(path.join(back.path, 'wip.txt'), 'pas fini');
  const events = [];
  office.on('task-removed', (id) => events.push(id));

  await assert.rejects(office.closeTask(tk.id), /encore 2 membres/);
  await assert.rejects(office.closeTask(tk.id, { releaseMembers: [a.id] }), /liste des membres a changé/);
  const out = await office.closeTask(tk.id, { releaseMembers: [a.id, b.id], removeCleanWorktrees: true });
  assert.deepEqual(out.released.sort(), [a.name, b.name].sort());
  assert.deepEqual(out.removedWorktrees, [front.path]);
  assert.deepEqual(out.keptWorktrees.map((k) => [k.path, k.reason]), [[back.path, '1 changement non commité']]);
  assert.deepEqual(events, [tk.id]);
  assert.equal(office.getState().tasks.length, 0);
  assert.equal(office.getState().agents.length, 0);
  assert.equal(existsSync(path.join(back.path, 'wip.txt')), true, 'le travail non commité est gardé');
  assert.equal(await branchExists(repo, 'feat/favoris'), true, 'les branches ne sont jamais supprimées en closant une tâche');
  // Le worktree gardé apparaît dans les worktrees conservés de son projet.
  assert.deepEqual((await office.projectInfo(api.id)).kept.map((k) => k.path), [back.path]);
});

test('clore une tâche en supprimant quand même un worktree non propre, seulement s’il n’a pas changé depuis l’affichage', async (t) => {
  const { repo, office, task, recruit } = await setup(t);
  const { task: t1, wt: w1 } = await task('feat/notes');
  const a = await recruit(t1, w1);
  await fs.writeFile(path.join(w1.path, 'NOTES.md'), '# Notes de travail\n');
  let info = await office.taskInfo(t1.id);
  const seen = info.worktrees[0].changesKey;
  assert.equal(info.worktrees[0].files, 1);
  assert.match(seen, /^[0-9a-f]{20}$/);

  // Le fichier est réécrit après l'affichage : l'empreinte change, le worktree est gardé.
  await fs.writeFile(path.join(w1.path, 'NOTES.md'), '# Notes de travail\nUne ligne de plus.\n');
  info = await office.taskInfo(t1.id);
  assert.notEqual(info.worktrees[0].changesKey, seen);
  const { task: t2, wt: w2 } = await task('feat/brouillon');
  await fs.writeFile(path.join(w2.path, 'brouillon.md'), 'à jeter');
  const stale = (await office.taskInfo(t2.id)).worktrees[0].changesKey;
  await fs.writeFile(path.join(w2.path, 'autre.md'), 'nouveau fichier');
  const kept = await office.closeTask(t2.id, { forceWorktrees: { [w2.id]: stale } });
  assert.deepEqual(kept.removedWorktrees, []);
  assert.match(kept.keptWorktrees[0].reason, /a changé depuis l’affichage/);
  assert.equal(existsSync(path.join(w2.path, 'autre.md')), true);

  // Empreinte à jour : le worktree part avec ses changements, la branche reste.
  const out = await office.closeTask(t1.id, { releaseMembers: [a.id], forceWorktrees: { [w1.id]: info.worktrees[0].changesKey } });
  assert.deepEqual(out.removedWorktrees, [w1.path]);
  assert.equal(existsSync(w1.path), false);
  assert.equal(await branchExists(repo, 'feat/notes'), true);
});

test('débrancher un projet : membres libérés sur confirmation, worktrees retirés des tâches, dépôt intact', async (t) => {
  const { repo, office, project, task, recruit } = await setup(t);
  const { task: t1, wt: clean } = await task('feat/fini');
  const { task: t2, wt: dirty } = await task('feat/en-cours');
  const a = await recruit(t1, clean);
  const b = await recruit(t2, dirty);
  await fs.writeFile(path.join(dirty.path, 'wip.txt'), 'pas fini');
  const events = [];
  office.on('project-removed', (id) => events.push(id));

  await assert.rejects(office.removeProject(project.id), /encore 2 membres/);
  await assert.rejects(office.removeProject(project.id, { releaseMembers: [a.id] }), /liste des membres a changé/);
  const out = await office.removeProject(project.id, { releaseMembers: true, removeCleanWorktrees: true });
  assert.deepEqual(out.released.sort(), [a.name, b.name].sort());
  assert.deepEqual(out.removedWorktrees, [clean.path]);
  assert.deepEqual(out.keptWorktrees.map((k) => [k.path, k.reason]), [[dirty.path, '1 changement non commité']]);
  assert.deepEqual(events, [project.id]);
  const st = office.getState();
  assert.equal(st.projects.length, 0);
  assert.deepEqual(st.tasks.map((x) => x.worktrees.length), [0, 0], 'les tâches restent, sans les worktrees de ce projet');
  assert.equal(existsSync(path.join(dirty.path, 'wip.txt')), true, 'le travail non commité est gardé');
  assert.equal(await branchExists(repo, 'feat/fini'), true, 'les branches ne sont jamais supprimées en débranchant');
  assert.equal((await git(repo, ['status', '--porcelain'])).trim(), '', 'le dépôt n’est pas touché');

  // Le même projet peut être rebranché.
  const again = await office.addProject(repo);
  assert.equal(again.existed, undefined);
});

test('un lien de dossier (jonction, npm link) dans le worktree : sa cible n’est jamais vidée', async (t) => {
  const { base, repo, office, project, task } = await setup(t);
  const lib = path.join(base, 'ma-lib');
  await fs.mkdir(lib);
  await fs.writeFile(path.join(lib, 'index.js'), 'export const x = 1;\n');
  await fs.appendFile(path.join(repo, '.git', 'info', 'exclude'), 'node_modules/\n');
  const { task: tk, wt } = await task('feat/lien');
  await fs.mkdir(path.join(wt.path, 'node_modules'));
  await fs.symlink(lib, path.join(wt.path, 'node_modules', 'ma-lib'), 'junction');
  const info = await office.taskInfo(tk.id);
  assert.deepEqual([info.worktrees[0].files, info.worktrees[0].ignored], [0, 0], 'node_modules est un cache : il ne bloque pas');
  const out = await office.removeTaskWorktree(tk.id, wt.id, { removeWorktree: true });
  assert.equal(out.worktreeRemoved, true);
  assert.equal(existsSync(wt.path), false);
  assert.equal(existsSync(path.join(lib, 'index.js')), true, 'la cible du lien est intacte');
  assert.equal(project.base, 'main');
});

test('commits sur une HEAD détachée, fichiers ignorés (.env) et branche de base : jamais perdus sans accord', async (t) => {
  const { repo, office, project, task } = await setup(t);
  await fs.appendFile(path.join(repo, '.git', 'info', 'exclude'), '.env\n');
  const { task: tk, wt } = await task('feat/detache');
  await git(wt.path, ['checkout', '-q', '--detach']);
  await fs.writeFile(path.join(wt.path, 'essai.txt'), 'x');
  await git(wt.path, ['add', '.']);
  await git(wt.path, ['commit', '-q', '-m', 'essai détaché']);
  await fs.writeFile(path.join(wt.path, '.env'), 'CLE=secrete\n');
  const info = (await office.taskInfo(tk.id)).worktrees[0];
  assert.deepEqual([info.strayCommits, info.ignored, info.ignoredSample], [1, 1, ['.env']]);
  await assert.rejects(office.removeTaskWorktree(tk.id, wt.id, { removeWorktree: true }), /1 fichier ignoré par git \(\.env\), 1 commit sur aucune branche/);
  assert.equal(office.getState().tasks[0].worktrees.length, 1);

  // Une tâche sur la branche de base du projet : cette branche n'est jamais supprimée.
  await git(repo, ['switch', '-q', '-c', 'autre']);
  const { task: tb, wt: wb } = await task('main');
  await fs.writeFile(path.join(wb.path, 'local.txt'), 'x');
  await git(wb.path, ['add', '.']);
  await git(wb.path, ['commit', '-q', '-m', 'commit local sur main']);
  const binfo = (await office.taskInfo(tb.id)).worktrees[0];
  assert.deepEqual([binfo.isBase, binfo.canDeleteBranch], [true, false]);
  await assert.rejects(office.removeTaskWorktree(tb.id, wb.id, { removeWorktree: true, deleteBranch: true, forceBranch: true }), /branche de base/);
  assert.equal(project.base, 'main');
});
