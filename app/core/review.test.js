// Tests de la visionneuse du travail d'un poste, sur un vrai dépôt git temporaire.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { git } from './git.js';
import { changes, fileView, listFiles, safePath, commits, commitChanges, commitFile, fullDiff, untrackedPatch, baseCandidates } from './review.js';

const isolated = path.join(os.tmpdir(), `bureau-gitconfig-review-${process.pid}`);
await fs.writeFile(isolated, '');
process.env.GIT_CONFIG_GLOBAL = isolated;
process.env.GIT_CONFIG_NOSYSTEM = '1';
after(() => fs.rm(isolated, { force: true }));

// main : README, a.js, vieux.js. Branche feat/x : un commit (a.js modifié, vieux.js renommé en neuf.js), puis
// des changements non commités (a.js encore, b.txt nouveau, image binaire nouvelle).
async function repo() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bureau-review-'));
  const g = (...a) => git(dir, a);
  await g('init', '-q', '-b', 'main');
  await g('config', 'user.name', 'Test');
  await g('config', 'user.email', 'test@example.invalid');
  await fs.writeFile(path.join(dir, 'README.md'), '# Démo\n');
  await fs.writeFile(path.join(dir, 'a.js'), 'const a = 1;\nconst b = 2;\n');
  await fs.writeFile(path.join(dir, 'vieux.js'), 'export const ancien = true;\n'.repeat(5));
  await g('add', '.');
  await g('commit', '-q', '-m', 'init');
  await g('checkout', '-q', '-b', 'feat/x');
  await fs.writeFile(path.join(dir, 'a.js'), 'const a = 1;\nconst b = 3;\n');
  await g('mv', 'vieux.js', 'neuf.js');
  await g('commit', '-q', '-am', 'Change b');
  await fs.appendFile(path.join(dir, 'a.js'), 'const c = 4;\n');
  await fs.writeFile(path.join(dir, 'b.txt'), 'un\ndeux\n');
  await fs.writeFile(path.join(dir, 'img.bin'), Buffer.from([0, 1, 2, 0, 3]));
  return dir;
}

test('fichiers changés : tout le travail de la branche, ou seulement le non commité', async () => {
  const dir = await repo();
  const all = await changes(dir, { base: 'main', scope: 'branch' });
  assert.equal(all.head, 'feat/x');
  assert.equal(all.baseFound, true);
  const by = Object.fromEntries(all.files.map((f) => [f.path, f]));
  assert.deepEqual([by['a.js'].code, by['a.js'].add, by['a.js'].del], ['M', 2, 1]);
  assert.deepEqual([by['neuf.js'].code, by['neuf.js'].orig], ['R', 'vieux.js']);
  assert.deepEqual([by['b.txt'].code, by['b.txt'].add, by['b.txt'].untracked], ['N', 2, true]);
  assert.equal(by['img.bin'].binary, true);
  assert.equal(all.commitCount, 1);
  const local = await changes(dir, { base: 'main', scope: 'local' });
  assert.deepEqual(local.files.map((f) => f.path), ['a.js', 'b.txt', 'img.bin']);
  assert.equal(local.files[0].add, 1);
  assert.equal(local.commitCount, 0);
  // Base introuvable : on compare au dernier commit, et on le dit.
  assert.equal((await changes(dir, { base: 'inexistante', scope: 'branch' })).baseFound, false);
});

test('un fichier : diff, nouveau fichier, renommage, binaire, contenu entier', async () => {
  const dir = await repo();
  const d = await fileView(dir, 'a.js', { base: 'main', scope: 'branch' });
  assert.match(d.diff, /^-const b = 2;$/m);
  assert.match(d.diff, /^\+const b = 3;$/m);
  assert.match(d.diff, /^\+const c = 4;$/m);
  const n = await fileView(dir, 'b.txt', { base: 'main', scope: 'local' });
  assert.equal(n.diff, '@@ -0,0 +1,2 @@\n+un\n+deux');
  assert.equal(n.isNew, true);
  const r = await fileView(dir, 'neuf.js', { base: 'main', scope: 'branch', orig: 'vieux.js' });
  assert.match(r.diff, /rename from vieux\.js/);
  assert.equal((await fileView(dir, 'img.bin', { scope: 'local' })).binary, true);
  const c = await fileView(dir, 'a.js', { mode: 'file' });
  assert.equal(c.content, 'const a = 1;\nconst b = 3;\nconst c = 4;\n');
  // Un fichier supprimé se lit à l'état d'avant.
  await fs.rm(path.join(dir, 'README.md'));
  const gone = await fileView(dir, 'README.md', { base: 'main', scope: 'local', mode: 'file' });
  assert.deepEqual([gone.content, gone.deleted], ['# Démo\n', true]);
  assert.match((await fileView(dir, 'README.md', { scope: 'local' })).diff, /^-# Démo$/m);
});

test('chemins : jamais hors du worktree ; liste de tous les fichiers du projet', async () => {
  const dir = await repo();
  for (const bad of ['../x', '/etc/passwd', 'C:\\Windows\\win.ini', 'a/../../x', '']) await assert.rejects(safePath(dir, bad), /refusé/);
  await assert.rejects(fileView(dir, '../secret.txt', { mode: 'file' }), /refusé/);
  assert.equal((await safePath(dir, 'src\\x.js')).rel, 'src/x.js');
  const { files } = await listFiles(dir);
  assert.deepEqual(files, ['a.js', 'b.txt', 'img.bin', 'neuf.js', 'README.md']);
});

async function emptyRepo(prefix) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  const g = (...a) => git(dir, a);
  await g('init', '-q', '-b', 'main');
  await g('config', 'user.name', 'Test');
  await g('config', 'user.email', 'test@example.invalid');
  return { dir, g };
}

// La branche main locale est en retard : origin/main a avancé de deux commits faits par d'autres, et la branche de
// la tâche est partie de là (rebase ou reprise d'une branche distante). Seul le travail de la tâche compte.
test('base locale en retard : les commits de origin/<base> ne passent pas pour du travail de la tâche', async () => {
  const { dir, g } = await emptyRepo('bureau-review-retard-');
  await fs.writeFile(path.join(dir, 'a.js'), 'const a = 1;\n');
  await g('add', '.');
  await g('commit', '-q', '-m', 'init');
  await g('checkout', '-q', '-b', 'amont');
  await fs.writeFile(path.join(dir, 'autre.js'), 'x\n');
  await g('add', '.');
  await g('commit', '-q', '-m', 'Autre 1');
  await fs.writeFile(path.join(dir, 'autre2.js'), 'y\n');
  await g('add', '.');
  await g('commit', '-q', '-m', 'Autre 2');
  await g('update-ref', 'refs/remotes/origin/main', 'HEAD');
  await g('checkout', '-q', '-b', 'feat/y');
  await g('branch', '-q', '-D', 'amont');
  await fs.writeFile(path.join(dir, 'a.js'), 'const a = 2;\n');
  await g('commit', '-q', '-am', 'Travail 1');
  await fs.writeFile(path.join(dir, 'c.js'), 'un\ndeux\n');
  await g('add', '.');
  await g('commit', '-q', '-m', 'Travail 2', '-m', 'Le détail du travail.');

  const all = await changes(dir, { base: 'main', scope: 'branch' });
  assert.deepEqual(all.files.map((f) => f.path), ['a.js', 'c.js']);
  assert.equal(all.commitCount, 2);
  // Du plus ancien au plus récent, avec leurs ajouts et suppressions.
  const log = await commits(dir, { base: 'main' });
  assert.equal(log.baseFound, true);
  assert.deepEqual(log.commits.map((c) => c.subject), ['Travail 1', 'Travail 2']);
  assert.deepEqual(log.commits.map((c) => [c.files, c.add, c.del, c.merge]), [[1, 1, 1, false], [1, 2, 0, false]]);
  assert.match(log.commits[0].sha, /^[0-9a-f]{40}$/);
  assert.ok(log.commits[0].time > 0);
  const d = await commitChanges(dir, log.commits[1].hash);
  assert.deepEqual([d.commit.subject, d.commit.body], ['Travail 2', 'Le détail du travail.']);
  // Base introuvable : aucun commit listé, et on le dit.
  assert.deepEqual(await commits(dir, { base: 'inexistante' }), { base: 'inexistante', baseFound: false, commits: [], truncated: false });
});

test('un commit : ses fichiers, le diff de chacun et le fichier tel qu’il était après ce commit', async () => {
  const dir = await repo();
  const { commits: [c] } = await commits(dir, { base: 'main' });
  assert.equal(c.subject, 'Change b');
  const d = await commitChanges(dir, c.sha);
  const by = Object.fromEntries(d.files.map((f) => [f.path, f]));
  assert.deepEqual(Object.keys(by).sort(), ['a.js', 'neuf.js']);
  assert.deepEqual([by['a.js'].code, by['a.js'].add, by['a.js'].del], ['M', 1, 1]);
  assert.deepEqual([by['neuf.js'].code, by['neuf.js'].orig], ['R', 'vieux.js']);
  // Le diff du commit seul : pas les changements non commités qui ont suivi.
  const diff = await commitFile(dir, 'a.js', c.sha);
  assert.match(diff.diff, /^-const b = 2;$/m);
  assert.match(diff.diff, /^\+const b = 3;$/m);
  assert.doesNotMatch(diff.diff, /const c = 4/);
  assert.equal((await commitFile(dir, 'a.js', c.sha, { mode: 'file' })).content, 'const a = 1;\nconst b = 3;\n');
  assert.match((await commitFile(dir, 'neuf.js', c.sha, { orig: 'vieux.js' })).diff, /rename from vieux\.js/);
  // Seul un identifiant hexadécimal d'un commit existant passe : ni option, ni expression, ni chemin.
  for (const bad of ['--output=x', 'HEAD', 'main', 'abc', 'HEAD~1', '']) await assert.rejects(commitChanges(dir, bad), /refusé/);
  await assert.rejects(commitChanges(dir, 'deadbeefdeadbeef'), /n’existe plus/);
  await assert.rejects(commitFile(dir, '../x', c.sha), /refusé/);
});

test('fusions et suppressions : seules les retouches faites en fusionnant, la dernière version d’un fichier supprimé', async () => {
  const { dir, g } = await emptyRepo('bureau-review-fusion-');
  await fs.writeFile(path.join(dir, 'f.txt'), 'un\n');
  await g('add', '.');
  await g('commit', '-q', '-m', 'init');
  await g('checkout', '-q', '-b', 'feat/z');
  await fs.writeFile(path.join(dir, 'f.txt'), 'feat\n');
  await g('commit', '-q', '-am', 'Feat');
  await g('checkout', '-q', 'main');
  await fs.writeFile(path.join(dir, 'f.txt'), 'main\n');
  await fs.writeFile(path.join(dir, 'g.txt'), 'g\n');
  await g('add', '.');
  await g('commit', '-q', '-m', 'Main 1');
  await g('checkout', '-q', 'feat/z');
  // Fusion avec conflit, résolu à la main.
  await g('merge', '-q', 'main').catch(() => {});
  await fs.writeFile(path.join(dir, 'f.txt'), 'résolu\n');
  await g('add', 'f.txt');
  await g('commit', '-q', '-m', 'Fusion de main');
  // Fusion sans conflit.
  await g('checkout', '-q', 'main');
  await fs.writeFile(path.join(dir, 'h.txt'), 'h\n');
  await g('add', '.');
  await g('commit', '-q', '-m', 'Main 2');
  await g('checkout', '-q', 'feat/z');
  await g('merge', '-q', '--no-edit', 'main');
  await g('rm', '-q', 'g.txt');
  await g('commit', '-q', '-m', 'Supprime g');

  const log = await commits(dir, { base: 'main' });
  // Les commits de main arrivés par les fusions ne sont pas ceux de la tâche.
  assert.deepEqual(log.commits.map((c) => [c.subject, c.merge]), [['Feat', false], ['Fusion de main', true], ['Merge branch \'main\' into feat/z', true], ['Supprime g', false]]);
  const resolved = await commitChanges(dir, log.commits[1].sha);
  assert.equal(resolved.commit.merge, true);
  assert.deepEqual(resolved.files.map((f) => f.path), ['f.txt']);
  assert.match((await commitFile(dir, 'f.txt', log.commits[1].sha)).diff, /^\+résolu$/m);
  assert.deepEqual((await commitChanges(dir, log.commits[2].sha)).files, []);
  const gone = await commitChanges(dir, log.commits[3].sha);
  assert.deepEqual(gone.files.map((f) => [f.path, f.code]), [['g.txt', 'D']]);
  assert.deepEqual(await commitFile(dir, 'g.txt', log.commits[3].sha, { mode: 'file' }), { path: 'g.txt', mode: 'file', content: 'g\n', truncated: false, deleted: true });
});

test('fichiers nouveaux pour le relecteur : leur contenu au format diff, sauf binaires et secrets', async () => {
  const dir = await repo();
  await fs.writeFile(path.join(dir, '.env'), 'MOT_DE_PASSE=hunter2\n');
  await fs.writeFile(path.join(dir, '.env.example'), 'MOT_DE_PASSE=\n');
  await fs.writeFile(path.join(dir, 'sans-fin.txt'), 'a\nb');
  const u = await untrackedPatch(dir);
  assert.ok(u.text.includes('diff --git a/b.txt b/b.txt\nnew file mode 100644\n--- /dev/null\n+++ b/b.txt\n@@ -0,0 +1,2 @@\n+un\n+deux\n'), u.text);
  assert.ok(u.text.includes('Binary files /dev/null and b/img.bin differ'));
  assert.ok(!u.text.includes('hunter2'), 'un secret n’est jamais recopié');
  assert.ok(u.text.includes('diff --git a/.env b/.env\nnew file mode 100644\n[contenu non recopié : ce fichier ressemble à un secret'));
  assert.ok(u.text.includes('+MOT_DE_PASSE=\n'), 'un modèle (.env.example) reste lisible');
  assert.ok(u.text.includes('+a\n+b\n\\ No newline at end of file\n'));
  assert.equal(u.hashes['.env'], undefined);
  assert.ok(u.hashes['b.txt']);
  // Seulement certains fichiers ; ou sans ceux qui n'ont pas changé depuis la relecture précédente.
  assert.ok(!(await untrackedPatch(dir, { paths: ['b.txt'] })).text.includes('img.bin'));
  const again = (await untrackedPatch(dir, { unchanged: (f, h) => u.hashes[f] === h })).text;
  assert.ok(!again.includes('b.txt') && !again.includes('sans-fin'), again);
  // Le diff de la branche, restreint à certains fichiers (un nom n'est jamais lu comme un motif).
  const one = await fullDiff(dir, { base: 'main', paths: ['a.js'] });
  assert.ok(one.includes('a/a.js'));
  assert.ok(!one.includes('neuf.js'));
  assert.equal(await fullDiff(dir, { base: 'main', paths: [] }), '');
  assert.equal(await fullDiff(dir, { base: 'main', paths: ['*.js'] }), '');
});

test('branche de base introuvable : la raison, et les branches qui ressemblent à une base', async () => {
  const dir = await repo();
  const missing = await changes(dir, { base: 'develop', scope: 'branch' });
  assert.equal(missing.baseFound, false);
  assert.equal(missing.baseIssue, 'missing');
  assert.equal((await changes(dir, { base: 'main', scope: 'branch' })).baseIssue, null);
  assert.deepEqual(await baseCandidates(dir), ['main']);
  // Une branche sans aucun ancêtre commun avec celle de la tâche.
  const lone = (await git(dir, ['commit-tree', '4b825dc642cb6eb9a060e54bf8d69288fbee4904', '-m', 'vide'])).trim();
  await git(dir, ['branch', 'autre', lone]);
  assert.equal((await changes(dir, { base: 'autre', scope: 'branch' })).baseIssue, 'unrelated');
});

